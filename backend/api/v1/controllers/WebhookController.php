<?php
declare(strict_types=1);
/** MxPay payment collection and payout webhook handlers (CSRF-exempt, token-authenticated). */

/** Decodes webhook payloads across JSON, $_POST multipart/form-data, and form-urlencoded bodies. */
function mxpay_parse_webhook_payload(string $raw, array $post): array {
  $decoded = $raw !== '' ? json_decode($raw, true) : null;
  if (is_array($decoded)) return $decoded;
  if (!empty($post)) return $post;
  if ($raw === '') return [];
  parse_str($raw, $parsed);
  return is_array($parsed) ? $parsed : [];
}

function mxpay_webhook_input(): array {
  $raw = file_get_contents('php://input') ?: '';
  if (strlen($raw) > 65536) fail(413, 'too_large', 'Payload too large');
  return mxpay_parse_webhook_payload($raw, $_POST);
}

function mxpay_is_success(mixed $v): bool {
  return $v === true || $v === 1 || $v === '1' || $v === 'true' || (is_string($v) && in_array(strtolower(trim($v)), ['success', 'completed', 'paid'], true));
}

function webhook_mxpay_deposit(string $token): never {
  mxpay_verify_webhook_token($token);
  $in = mxpay_webhook_input();
  $orderId = is_string($in['order_id'] ?? null) ? trim($in['order_id']) : '';
  if ($orderId === '') fail(422, 'validation', 'order_id is required');

  $statusVal = $in['status'] ?? null;
  $paidPaise = isset($in['amount']) ? in_array(gettype($in['amount']), ['integer', 'double', 'string'], true) ? inr_to_paise($in['amount']) : 0 : 0;
  $platformId = is_string($in['platform_id'] ?? null) ? substr(trim($in['platform_id']), 0, 64) : null;

  $dup = (bool)tx(function (PDO $p) use ($orderId, $statusVal, $paidPaise, $platformId, $in): bool {
    $s = $p->prepare('SELECT * FROM deposits WHERE order_id = ? FOR UPDATE');
    $s->execute([$orderId]);
    $dep = $s->fetch();
    if (!$dep) fail(404, 'not_found', 'Deposit order not found');
    if ($dep['status'] === 'success') return true;

    $rawJson = json_encode($in, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    if (mxpay_is_success($statusVal) && $paidPaise >= (int)$dep['amount_paise']) {
      $uid = (int)$dep['user_id'];
      $amt = (int)$dep['amount_paise'];
      $p->prepare("UPDATE deposits SET status = 'success', platform_id = ?, raw_callback = ?, paid_at = UTC_TIMESTAMP() WHERE id = ?")
        ->execute([$platformId, $rawJson, (int)$dep['id']]);
      $w = lock_wallet($p, $uid);
      $newTotal = (int)$w['deposit_paise'] + (int)$w['withdrawable_paise'] + $amt;
      $p->prepare('UPDATE wallets SET deposit_paise = deposit_paise + ?, total_deposited_paise = total_deposited_paise + ? WHERE user_id = ?')
        ->execute([$amt, $amt, $uid]);
      record_wallet_tx($p, $uid, 'deposit', 'deposit', 'credit', $amt, $newTotal, $orderId, 'success', 'Deposit confirmed');
    } elseif ($statusVal !== null && !mxpay_is_success($statusVal)) {
      $p->prepare("UPDATE deposits SET status = 'failed', platform_id = ?, raw_callback = ? WHERE id = ?")
        ->execute([$platformId, $rawJson, (int)$dep['id']]);
    }
    return false;
  });

  ok(['received' => true, 'duplicate' => $dup]);
}

function webhook_mxpay_payout(string $token): never {
  // Legacy payout URL is kept, but now requires the same confirmed final-status contract.
  mxpay_verify_webhook_token($token);
  webhook_withdrawal_callback();
}

function webhook_withdrawal_callback(): never {
  $raw = file_get_contents('php://input') ?: '';
  if (strlen($raw)>65536) fail(413,'too_large','Payload too large');
  withdrawal_callback_auth($raw);
  $input = mxpay_parse_webhook_payload($raw, $_POST);
  if (!is_array($input) || count($input)>40) fail(422,'validation','Invalid callback payload');
  $result = tx(fn(PDO $p)=>withdrawal_apply_verified($p,$input));
  ok(['received'=>true]+$result);
}

/** Redacts secrets and bank details while keeping callback contract fields/types intact. */
function mxpay_payout_debug_sanitize(array $data, int $depth = 0): array {
  if ($depth > 4) return ['_truncated' => true];
  $out = [];
  foreach ($data as $k => $v) {
    $ks = (string)$k;
    $isSensitive = (bool)preg_match('/(?:^|_)(?:key|api_key|apikey|secret|token|sig|sign|signature|hmac|hash|password|cookie|authorization|ifsc|upi|vpa)(?:$|_)|account_?number|account_?no|acc_?no|account_?name|bank_?account|bank_?name|holder_?name|account_?holder|beneficiary_?(?:acc|account|name|vpa)|upi_?id|vpa_?id/i', $ks);
    if ($isSensitive) {
      $len = is_scalar($v) ? strlen((string)$v) : (is_array($v) ? count($v) : 0);
      $out[$ks] = sprintf('***REDACTED*** (type=%s, len=%d)', gettype($v), $len);
      continue;
    }
    if (is_array($v)) {
      $out[$ks] = mxpay_payout_debug_sanitize($v, $depth + 1);
      continue;
    }
    if (is_string($v)) {
      $out[$ks] = ['type' => 'string', 'value' => substr($v, 0, 500)];
    } elseif (is_bool($v) || is_int($v) || is_float($v) || $v === null) {
      $out[$ks] = ['type' => gettype($v), 'value' => $v];
    } else {
      $out[$ks] = ['type' => gettype($v)];
    }
  }
  return $out;
}

/** Collects safe HTTP request header metadata without reading server environment secrets. */
function mxpay_payout_debug_headers(array $server): array {
  $headers = [];
  foreach ($server as $k => $v) {
    if (!is_string($k) || !is_string($v)) continue;
    if ($k !== 'CONTENT_TYPE' && $k !== 'CONTENT_LENGTH' && !str_starts_with($k, 'HTTP_')) continue;
    if (preg_match('/(?:SIGNATURE|TOKEN|SECRET|AUTH|COOKIE|KEY)/i', $k)) {
      $headers[$k] = sprintf('[present len=%d, hex=%s]', strlen($v), preg_match('/^[a-f0-9]+$/i', $v) ? 'true' : 'false');
    } else {
      $headers[$k] = strtr(substr($v, 0, 120), "\r\n", '  ');
    }
  }
  ksort($headers);
  return $headers;
}

/** Writes sanitized callback structure to protected storage/logs/*.txt when explicitly enabled. */
function mxpay_payout_debug_capture(string $raw, array $query, array $post, array $server, ?string $logFile = null): array {
  $cfg = app_config()['mxpay'] ?? [];
  if (($cfg['payout_debug_log'] ?? false) !== true) fail(404, 'not_found', 'Endpoint not found');
  if (strlen($raw) > 65536) fail(413, 'too_large', 'Payload too large');

  $decoded = $raw !== '' ? json_decode($raw, true) : null;
  $parsedFromRaw = null;
  if (!is_array($decoded) && $raw !== '' && empty($post)) {
    parse_str($raw, $parsedFromRaw);
  }
  $fields = is_array($decoded) ? $decoded : (!empty($post) ? $post : (is_array($parsedFromRaw) ? $parsedFromRaw : []));
  $format = is_array($decoded) ? 'json' : (!empty($post) ? 'post_form' : (is_array($parsedFromRaw) ? 'raw_urlencoded' : ($raw === '' ? 'empty' : 'unparsed_raw')));

  $entry = [
    'timestamp' => gmdate('c'),
    'method' => (string)($server['REQUEST_METHOD'] ?? 'UNKNOWN'),
    'content_type' => (string)($server['CONTENT_TYPE'] ?? $server['HTTP_CONTENT_TYPE'] ?? ''),
    'body_format' => $format,
    'headers' => mxpay_payout_debug_headers($server),
    'query' => mxpay_payout_debug_sanitize($query),
    'fields' => mxpay_payout_debug_sanitize($fields),
  ];
  if ($format === 'unparsed_raw') {
    $entry['raw_length'] = strlen($raw);
  }

  $target = $logFile ?? (dirname(__DIR__) . '/storage/logs/mxpay-payout-callback.txt');
  $dir = dirname($target);
  if (!is_dir($dir) && !@mkdir($dir, 0750, true) && !is_dir($dir)) {
    fail(500, 'log_dir_error', 'Unable to prepare log directory');
  }
  $block = "=== {$entry['timestamp']} ===\n" . json_encode($entry, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) . "\n\n";
  if (@file_put_contents($target, $block, FILE_APPEND | LOCK_EX) === false) {
    fail(500, 'log_write_error', 'Unable to write callback log');
  }
  return ['received' => true, 'logged' => true, 'format' => $format];
}

function webhook_mxpay_payout_debug(string $token): never {
  mxpay_verify_webhook_token($token);
  $raw = file_get_contents('php://input') ?: '';
  $res = mxpay_payout_debug_capture($raw, $_GET, $_POST, $_SERVER);
  ok($res);
}
