<?php
declare(strict_types=1);

const WITHDRAWAL_STATUSES = ['PENDING_ADMIN_APPROVAL','REJECTED','APPROVED','PROCESSING','SUCCESS','FAILED','API_UNKNOWN'];
const WITHDRAWAL_OPEN = ['APPROVED','PROCESSING','API_UNKNOWN'];

function withdrawal_timeline(PDO $p, int $id, bool $forAdmin = false): array {
  $s = $p->prepare('SELECT status,description,created_at FROM withdrawal_events WHERE withdrawal_id=? ORDER BY id');
  $s->execute([$id]);
  return array_map(
    fn($r) => [
      'status' => $r['status'],
      'description' => $forAdmin ? $r['description'] : user_safe_payment_text((string)$r['description'], (string)$r['status']),
      'date' => iso_utc($r['created_at']),
    ],
    $s->fetchAll()
  );
}

function withdrawal_settings(PDO $p, bool $lock = false): array {
  $s = $p->query("SELECT setting_key,setting_value FROM platform_settings WHERE setting_key LIKE 'withdrawal_%' ORDER BY setting_key" . ($lock ? ' FOR UPDATE' : ''));
  $m = $s->fetchAll(PDO::FETCH_KEY_PAIR);
  return ['withdrawalsEnabled' => ($m['withdrawal_enabled'] ?? '1') === '1',
    'feeEnabled' => ($m['withdrawal_fee_enabled'] ?? '1') === '1',
    'feeBasisPoints' => (int)($m['withdrawal_fee_basis_points'] ?? 500),
    'minimum' => paise_to_inr((int)($m['withdrawal_min_paise'] ?? 10000)),
    'maximum' => paise_to_inr((int)($m['withdrawal_max_paise'] ?? 50000000))];
}

function withdrawal_amount(mixed $value): int {
  if (!is_int($value) && !is_float($value) && !is_string($value)) fail(422,'validation','Enter a valid withdrawal amount');
  $v = trim((string)$value);
  if (!preg_match('/^\d{1,7}(?:\.\d{1,2})?$/', $v)) fail(422,'validation','Use a positive amount with at most two decimal places');
  $parts = explode('.', $v);
  return (int)$parts[0] * 100 + (int)str_pad($parts[1] ?? '', 2, '0');
}

function withdrawal_quote(int $amount, array $settings): array {
  if (($settings['withdrawalsEnabled'] ?? true) === false) fail(422,'withdrawals_disabled','Withdrawals are currently paused by admin');
  $bps = $settings['feeEnabled'] ? (int)$settings['feeBasisPoints'] : 0;
  if ($amount < inr_to_paise($settings['minimum']) || $amount > inr_to_paise($settings['maximum'])) fail(422,'withdrawal_limit','Amount must be within the withdrawal limits');
  if ($bps < 0 || $bps > 10000) fail(500,'invalid_settings','Withdrawal fee settings are invalid');
  $fee = intdiv($amount * $bps + 5000, 10000);
  if ($amount - $fee <= 0) fail(422,'invalid_payout','Net bank payout must be greater than zero');
  return ['amountPaise'=>$amount,'feeBasisPoints'=>$bps,'feePaise'=>$fee,'netPaise'=>$amount-$fee,
    'amount'=>paise_to_inr($amount),'feePercent'=>$bps/100,'feeAmount'=>paise_to_inr($fee),'netPayout'=>paise_to_inr($amount-$fee)];
}

function bank_plain(array $bank): array {
  foreach (['bank_name','account_number','account_name','ifsc'] as $field) {
    $stored = (string)$bank[$field];
    $bank[$field] = str_starts_with($stored,'enc:v1:') ? secret_decrypt($stored, 'bank:' . $bank['user_id'] . ':' . $field) : $stored;
  }
  return $bank;
}

function bank_encrypted(array $bank): array {
  foreach (['bank_name','account_number','account_name','ifsc'] as $field) {
    $bank[$field] = secret_encrypt((string)$bank[$field], 'bank:' . $bank['user_id'] . ':' . $field);
  }
  return $bank;
}

function withdrawal_event(PDO $p, array $w, string $key, string $status, string $description, ?int $admin = null): void {
  $p->prepare('INSERT INTO withdrawal_events (withdrawal_id,event_key,status,description,admin_id) VALUES (?,?,?,?,?)')
    ->execute([(int)$w['id'],$key,$status,substr($description,0,255),$admin]);
}

function withdrawal_notify(PDO $p, array $w, string $message, ?int $admin = null): void {
  $p->prepare("INSERT INTO notifications (title,body,audience,user_id,created_by_admin_id) VALUES (?,?,'user',?,?)")
    ->execute(['Withdrawal ' . $w['order_id'],substr($message,0,1000),(int)$w['user_id'],$admin]);
}

function withdrawal_row(PDO $p, string $orderId, bool $lock = false): array {
  if (!preg_match('/^[A-Za-z0-9_-]{3,32}$/',$orderId)) fail(404,'not_found','Withdrawal not found');
  $s = $p->prepare('SELECT * FROM withdrawals WHERE order_id=?' . ($lock ? ' FOR UPDATE' : ''));
  $s->execute([$orderId]);
  $w = $s->fetch();
  if (!$w) fail(404,'not_found','Withdrawal not found');
  return $w;
}

function withdrawal_submit(PDO $p, int $uid, int $amount, int $bankId, string $key, array $expected): array {
  if (!preg_match('/^[A-Za-z0-9_-]{16,64}$/',$key)) fail(422,'validation','A unique request key is required');
  $settings = withdrawal_settings($p,true);
  $wallet = lock_wallet($p,$uid);
  $fingerprint = hash('sha256',json_encode([$amount,$bankId,$expected]));
  $s = $p->prepare('SELECT * FROM withdrawals WHERE user_id=? AND request_key=?');
  $s->execute([$uid,$key]);
  $existing = $s->fetch();
  if ($existing) {
    if (!hash_equals((string)$existing['request_fingerprint'],$fingerprint)) fail(409,'idempotency_conflict','Request key was already used for different details');
    return $existing;
  }
  $quote = withdrawal_quote($amount,$settings);
  if (($expected['feeBasisPoints'] ?? null) !== $quote['feeBasisPoints'] || ($expected['feePaise'] ?? null) !== $quote['feePaise'] || ($expected['netPaise'] ?? null) !== $quote['netPaise']) {
    fail(409,'quote_changed','Withdrawal fee changed. Review the updated calculation before confirming.');
  }
  if ((int)$wallet['withdrawable_paise'] < $amount) fail(422,'insufficient_balance','Amount exceeds your withdrawable balance');
  $s = $p->prepare('SELECT * FROM bank_accounts WHERE id=? AND user_id=? AND deleted_at IS NULL');
  $s->execute([$bankId,$uid]);
  $bank = $s->fetch();
  if (!$bank) fail(422,'validation','Select a valid bank account');
  $bank = bank_encrypted(bank_plain($bank));
  $order = make_ref('WDR');
  $p->prepare("INSERT INTO withdrawals (order_id,user_id,bank_account_id,bank_name,account_number,account_name,ifsc,amount_paise,fee_basis_points,fee_paise,net_paise,request_key,request_fingerprint,status) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,'PENDING_ADMIN_APPROVAL')")
    ->execute([$order,$uid,$bankId,$bank['bank_name'],$bank['account_number'],$bank['account_name'],$bank['ifsc'],$amount,$quote['feeBasisPoints'],$quote['feePaise'],$quote['netPaise'],$key,$fingerprint]);
  $p->prepare('UPDATE wallets SET withdrawable_paise=withdrawable_paise-?,pending_withdrawal_paise=pending_withdrawal_paise+? WHERE user_id=?')->execute([$amount,$amount,$uid]);
  record_wallet_tx($p,$uid,'withdrawal','withdrawable','debit',$amount,(int)$wallet['deposit_paise']+(int)$wallet['withdrawable_paise']-$amount,$order,'pending','');
  $w = withdrawal_row($p,$order);
  withdrawal_event($p,$w,'submitted','PENDING_ADMIN_APPROVAL','User submitted request — awaiting');
  withdrawal_notify($p,$w,'Your withdrawal is pending');
  return $w;
}

/** Must run inside a transaction with the withdrawal row already locked. */
function withdrawal_settle(PDO $p, array $w, string $status, string $reason, ?string $gatewayId = null, ?int $admin = null): bool {
  if (in_array($w['status'],['SUCCESS','FAILED','REJECTED'],true)) return false;
  if ($status === 'REJECTED' && $w['status'] !== 'PENDING_ADMIN_APPROVAL') fail(409,'invalid_state','Only requests pending approval can be rejected');
  if ($status !== 'REJECTED' && !in_array($w['status'],WITHDRAWAL_OPEN,true)) fail(409,'invalid_state','Payout has not been approved');
  if (!in_array($status,['SUCCESS','FAILED','REJECTED'],true)) fail(422,'invalid_status','Invalid final payout status');
  $wallet = lock_wallet($p,(int)$w['user_id']);
  $amount = (int)$w['amount_paise'];
  if ((int)$wallet['pending_withdrawal_paise'] < $amount) fail(409,'wallet_inconsistent','Pending withdrawal accounting needs reconciliation');
  $refund = $status !== 'SUCCESS' ? $amount : 0;
  $earnedFee = $status === 'SUCCESS' ? (int)$w['fee_paise'] : 0;
  $paid = $status === 'SUCCESS' ? (int)$w['net_paise'] : 0;
  $p->prepare('UPDATE wallets SET pending_withdrawal_paise=pending_withdrawal_paise-?,withdrawable_paise=withdrawable_paise+?,total_withdrawn_paise=total_withdrawn_paise+? WHERE user_id=?')
    ->execute([$amount,$refund,$paid,(int)$w['user_id']]);
  $p->prepare('UPDATE withdrawals SET status=?,earned_fee_paise=?,refunded_paise=?,gateway_message=?,gateway_transaction_id=COALESCE(?,gateway_transaction_id),completed_at=UTC_TIMESTAMP() WHERE id=?')
    ->execute([$status,$earnedFee,$refund,substr($reason,0,255),$gatewayId,(int)$w['id']]);
  $p->prepare("UPDATE wallet_transactions SET status=? WHERE ref_id=? AND user_id=? AND type='withdrawal' AND status='pending'")
    ->execute([$status==='SUCCESS'?'success':'failed',$w['order_id'],(int)$w['user_id']]);
  withdrawal_event($p,$w,'final',$status,$reason,$admin);
  if ($refund) {
    record_wallet_tx($p,(int)$w['user_id'],'refund','withdrawable','credit',$refund,(int)$wallet['deposit_paise']+(int)$wallet['withdrawable_paise']+$refund,$w['order_id'],'success','Full withdrawal refund — no processing fee charged');
    withdrawal_event($p,$w,'refunded',$status,'Full requested amount refunded to withdrawable balance',$admin);
  }
  withdrawal_notify($p,$w,$status==='SUCCESS' ? 'Bank payout successful. Received ₹'.paise_to_inr($paid).'; processing fee ₹'.paise_to_inr($earnedFee).'.' : $reason.' Full amount ₹'.paise_to_inr($refund).' refunded; no fee charged.',$admin);
  return true;
}

/** No provider-authentication or status contract is assumed from undocumented behavior. */
function withdrawal_gateway_ready(): array {
  $cfg = app_config()['mxpay'] ?? [];
  if (($cfg['payout_verification_confirmed'] ?? false) !== true || !in_array($cfg['payout_callback_auth'] ?? '',['hmac_sha256','callback_token'],true)) {
    fail(503,'payout_verification_unconfigured','MXPay payout verification must be confirmed and configured before approving payouts.');
  }
  $key = (string)(getenv('MXPAY_API_KEY') ?: '');
  if ($key === '') fail(503,'payout_key_unconfigured','MXPAY_API_KEY is not configured in the server environment');
  $callbackSecret = (string)(getenv('MXPAY_PAYOUT_CALLBACK_SECRET') ?: '');
  if ($callbackSecret === '') fail(503,'payout_verification_unconfigured','Payout callback authentication is not configured');
  $url = (string)($cfg['payout_callback_url'] ?? '');
  if (!filter_var($url,FILTER_VALIDATE_URL) || parse_url($url,PHP_URL_SCHEME)!=='https') fail(503,'payout_callback_unconfigured','Configure an HTTPS payout callback URL');
  return $cfg + ['payout_api_key'=>$key,'payout_callback_secret'=>$callbackSecret];
}

/** Sends once, with no retries. Even invalid JSON or HTTP errors remain uncertain. */
function withdrawal_gateway_request(array $params, string $path = '/api/payout'): array {
  $cfg = withdrawal_gateway_ready();
  if (!preg_match('#^/api/[A-Za-z0-9/_-]+$#',$path)) fail(503,'invalid_gateway_path','Invalid MXPay status API path');
  $ch = curl_init('https://mxpay.one'.$path);
  curl_setopt_array($ch,[CURLOPT_POST=>true,CURLOPT_POSTFIELDS=>http_build_query(['api_key'=>$cfg['payout_api_key']]+$params),CURLOPT_RETURNTRANSFER=>true,CURLOPT_TIMEOUT=>30,CURLOPT_CONNECTTIMEOUT=>10,CURLOPT_FOLLOWLOCATION=>false,CURLOPT_HTTPHEADER=>['Content-Type: application/x-www-form-urlencoded','Accept: application/json']]);
  $raw = curl_exec($ch);
  $errno = curl_errno($ch);
  $http = (int)curl_getinfo($ch,CURLINFO_HTTP_CODE);
  curl_close($ch);
  return ['raw'=>is_string($raw)?$raw:'','json'=>is_string($raw)?json_decode($raw,true):null,'http'=>$http,'error'=>$errno ? 'transport_error_'.$errno : null];
}

/** Formats a concise, secret-redacted MXPay failure reason without losing fail-closed locks. */
function withdrawal_gateway_error_message(array $result): string {
  $http = (int)($result['http'] ?? 0);
  $err = is_string($result['error'] ?? null) ? trim($result['error']) : '';
  $json = is_array($result['json'] ?? null) ? $result['json'] : [];
  $gwIp = null;
  foreach (['Your Server IP', 'user_ip', 'ip'] as $ipKey) {
    $candidate = $json[$ipKey] ?? null;
    if (is_string($candidate) && filter_var(trim($candidate), FILTER_VALIDATE_IP) !== false) {
      $gwIp = trim($candidate);
      break;
    }
  }
  $rawMsg = null;
  foreach (['message', 'error', 'msg'] as $k) {
    if (isset($json[$k]) && is_string($json[$k]) && trim($json[$k]) !== '') {
      $rawMsg = $json[$k];
      break;
    }
  }
  if ($rawMsg !== null) {
    $clean = trim((string)preg_replace('/\s+/', ' ', $rawMsg));
    $clean = (string)preg_replace(['/\b[A-F0-9]{8}(?:-[A-F0-9]{8}){3,}\b/i', '/\b[a-f0-9]{32,}\b/i'], '***', $clean);
    $ipLabel = ($gwIp !== null && !str_contains($clean, $gwIp)) ? "Server IP: $gwIp" : null;
    $meta = array_values(array_filter([$http > 0 ? "HTTP $http" : null, $ipLabel]));
    $tail = ($meta ? ' (' . implode(', ', $meta) . ')' : '') . '. Funds remain locked; verify status before any action.';
    $maxDetail = max(40, 255 - 13 - strlen($tail));
    return 'MXPay error: ' . substr($clean, 0, $maxDetail) . $tail;
  }
  $ipSuffix = $gwIp !== null ? ", Server IP: $gwIp" : '';
  $ipParen = $gwIp !== null ? " (Server IP: $gwIp)" : '';
  if ($err !== '') return substr("MXPay connection failed ($err$ipSuffix). Funds remain locked; verify status before any action.", 0, 255);
  if ($http >= 400 || $http === 0) return substr("MXPay returned HTTP $http with an unreadable response$ipParen. Funds remain locked; verify status before any action.", 0, 255);
  return substr("MXPay returned an unconfirmed response (HTTP $http$ipSuffix). Funds remain locked; verify status before any action.", 0, 255);
}

/** Validates required MXPay bank/amount prerequisites before locking a payout attempt. */
function withdrawal_approve_preflight(array $w, array $bank): void {
  foreach (['bank_name', 'account_number', 'account_name', 'ifsc'] as $field) {
    if (trim((string)($bank[$field] ?? '')) === '') {
      fail(422, 'validation', 'Incomplete bank details; reject this request and ask the user to update bank details.');
    }
  }
  $ifsc = strtoupper(trim((string)$bank['ifsc']));
  if (!preg_match('/^[A-Z]{4}0[A-Z0-9]{6}$/', $ifsc)) {
    fail(422, 'invalid_ifsc', 'Invalid IFSC code — must match 11-character format (e.g. HDFC0001234). Reject and refund if user bank details are invalid.');
  }
  $netPaise = (int)($w['net_paise'] ?? 0);
  if ($netPaise < 10000) {
    fail(422, 'below_gateway_minimum', 'Net bank payout ₹' . number_format($netPaise / 100, 2, '.', '') . ' is below MXPay minimum payout limit of ₹100. Reject to refund the full amount.');
  }
}

function withdrawal_approve(string $order, array $admin): array {
  $cfg = withdrawal_gateway_ready(); // Validate before changing state or locking funds further.
  $w = tx(function(PDO $p) use($order,$admin) {
    $w = withdrawal_row($p,$order,true);
    if ($w['status'] !== 'PENDING_ADMIN_APPROVAL') fail(409,'invalid_state','This request was already reviewed; never resend a payout');
    withdrawal_approve_preflight($w, bank_plain($w));
    try {
      $p->prepare('INSERT INTO withdrawal_payout_attempts (withdrawal_id) VALUES (?)')->execute([(int)$w['id']]);
    } catch (PDOException $e) {
      if ((string)$e->getCode() === '23000') fail(409,'payout_attempt_exists','A payout attempt has already been recorded for this withdrawal; never resend the same request.');
      throw $e;
    }
    $p->prepare("UPDATE withdrawals SET status='APPROVED',reviewed_by_admin_id=?,reviewed_at=UTC_TIMESTAMP(),payout_started_at=UTC_TIMESTAMP() WHERE id=?")->execute([(int)$admin['id'],(int)$w['id']]);
    withdrawal_event($p,$w,'approved','APPROVED','Admin approved bank payout',(int)$admin['id']);
    admin_log($admin,'withdrawal_approved','withdrawal',$order,['requestedPaise'=>(int)$w['amount_paise'],'netPaise'=>(int)$w['net_paise']]);
    return $w;
  });
  $bank = bank_plain($w);
  $callback = $cfg['payout_callback_url'];
  if ($cfg['payout_callback_auth']==='callback_token') $callback .= (str_contains($callback,'?')?'&':'?').'token='.rawurlencode($cfg['payout_callback_secret']);
  try {
    $result = withdrawal_gateway_request(['amount'=>number_format((int)$w['net_paise']/100,2,'.',''),'order_id'=>$order,'bank_name'=>$bank['bank_name'],'account_number'=>$bank['account_number'],'account_name'=>$bank['account_name'],'ifsc'=>strtoupper(trim((string)$bank['ifsc'])),'callback'=>$callback]);
  } catch (Throwable $e) {
    $result = ['raw'=>'','json'=>null,'http'=>0,'error'=>'transport_exception'];
  }
  tx(function(PDO $p) use($order,$result,$admin) {
    $cur = withdrawal_row($p,$order,true);
    $stored = secret_encrypt($result['raw'],'payout-response:'.$cur['id']);
    $p->prepare('UPDATE withdrawal_payout_attempts SET response_encrypted=?,http_code=?,transport_error=?,responded_at=UTC_TIMESTAMP() WHERE withdrawal_id=?')->execute([$stored,$result['http'],$result['error'],(int)$cur['id']]);
    if ($cur['status']!=='APPROVED') return; // A callback may have arrived during the HTTP call.
    $accepted = !$result['error'] && $result['http']>=200 && $result['http']<300 && is_array($result['json']) && ($result['json']['status'] ?? null)===true && ($result['json']['order_id'] ?? '')===$order;
    $status = $accepted?'PROCESSING':'API_UNKNOWN';
    $message = $accepted?'Payment gateway accepted payout; awaiting verified final confirmation':withdrawal_gateway_error_message($result);
    $p->prepare('UPDATE withdrawals SET status=?,gateway_message=? WHERE id=?')->execute([$status,$message,(int)$cur['id']]);
    withdrawal_event($p,$cur,'gateway_response',$status,$message,(int)$admin['id']);
    admin_log($admin,'withdrawal_gateway_response','withdrawal',$order,['status'=>$status,'http'=>$result['http']]);
  });
  return withdrawal_row(db(),$order);
}

function withdrawal_verified_status(array $input): string {
  $cfg = app_config()['mxpay'] ?? [];
  $raw = $input['status'] ?? null;
  // Boolean API acceptance must never become a final payout result.
  if (!is_string($raw)) return 'API_UNKNOWN';
  if (in_array($raw,$cfg['payout_success_values'] ?? ['SUCCESS'],true)) return 'SUCCESS';
  if (in_array($raw,$cfg['payout_failure_values'] ?? ['FAILED'],true)) return 'FAILED';
  if (in_array($raw,$cfg['payout_processing_values'] ?? ['PROCESSING'],true)) return 'PROCESSING';
  return 'API_UNKNOWN';
}

/** Normalizes verified provider callback fields (supports standard and MXPay payamount/tradeId form keys). */
function withdrawal_callback_fields(array $input): array {
  $rawAmount = $input['amount'] ?? $input['payamount'] ?? null;
  if (isset($input['amount'], $input['payamount']) && withdrawal_amount($input['amount']) !== withdrawal_amount($input['payamount'])) {
    fail(422,'amount_mismatch','Conflicting payout amount fields');
  }
  $status = withdrawal_verified_status($input);
  $rawId = $input['transaction_id'] ?? $input['tradeId'] ?? null;
  $id = (is_string($rawId) || is_int($rawId)) && trim((string)$rawId) !== '' ? substr(trim((string)$rawId),0,128) : null;
  $msg = is_string($input['message'] ?? null) ? trim($input['message']) : '';
  $reason = $msg !== '' ? substr($msg,0,255) : ($status==='SUCCESS'?'Payment successful':($status==='FAILED'?'Payment permanently failed':'Awaiting verified final payment'));
  return ['net_paise'=>withdrawal_amount($rawAmount),'status'=>$status,'transaction_id'=>$id,'reason'=>$reason];
}

function withdrawal_apply_verified(PDO $p, array $input): array {
  $order = is_string($input['order_id'] ?? null)?trim($input['order_id']):'';
  $w = withdrawal_row($p,$order,true);
  if (!in_array($w['status'],WITHDRAWAL_OPEN,true) && !in_array($w['status'],['SUCCESS','FAILED'],true)) fail(409,'invalid_state','This withdrawal has no approved payout');
  $fields = withdrawal_callback_fields($input);
  if ($fields['net_paise']!==(int)$w['net_paise']) fail(422,'amount_mismatch','Payout amount does not match the saved net amount');
  $status = $fields['status'];
  $id = $fields['transaction_id'];
  $reason = $fields['reason'];
  if (in_array($w['status'],['SUCCESS','FAILED'],true)) {
    if ($status!==$w['status']) fail(409,'conflicting_callback','Conflicting final payout result; manual reconciliation required');
    return ['duplicate'=>true,'status'=>$w['status']];
  }
  // Callback payload includes bank data on some providers: keep it encrypted at rest.
  $p->prepare('UPDATE withdrawals SET raw_callback=?,last_checked_at=UTC_TIMESTAMP() WHERE id=?')->execute([json_encode(['encrypted'=>secret_encrypt(json_encode($input),'payout-callback:'.$w['id'])]),(int)$w['id']]);
  if (in_array($status,['SUCCESS','FAILED'],true)) {
    withdrawal_settle($p,$w,$status,$reason,$id);
  } elseif ($w['status']!==$status) {
    $p->prepare('UPDATE withdrawals SET status=?,gateway_message=? WHERE id=?')->execute([$status,$reason,(int)$w['id']]);
    withdrawal_event($p,$w,'verified-'.bin2hex(random_bytes(8)),$status,$reason);
  }
  return ['duplicate'=>false,'status'=>$status];
}

function withdrawal_callback_auth(string $raw): void {
  $cfg = withdrawal_gateway_ready();
  if ($cfg['payout_callback_auth']==='hmac_sha256') {
    $provided = $_SERVER['HTTP_X_MXPAY_SIGNATURE'] ?? '';
    if (!is_string($provided) || !preg_match('/^[a-f0-9]{64}$/i',$provided) || !hash_equals(hash_hmac('sha256',$raw,$cfg['payout_callback_secret']),strtolower($provided))) fail(403,'forbidden','Invalid payout callback authentication');
  } else {
    $token = $_GET['token'] ?? '';
    if (!is_string($token) || !hash_equals($cfg['payout_callback_secret'],$token)) fail(403,'forbidden','Invalid payout callback authentication');
  }
}

function withdrawal_reconcile(string $order): array {
  $cfg = withdrawal_gateway_ready();
  $path = (string)($cfg['payout_status_path'] ?? '');
  if ($path==='') fail(503,'status_api_unconfigured','MXPay order-status API contract is not configured. No retry or refund was made.');
  $w = withdrawal_row(db(),$order);
  if (!in_array($w['status'],WITHDRAWAL_OPEN,true)) return $w;
  $result = withdrawal_gateway_request(['order_id'=>$order],$path);
  $reconcileError = null;
  tx(function(PDO $p) use($order,$result,&$reconcileError) {
    $cur = withdrawal_row($p,$order,true);
    if (!in_array($cur['status'],WITHDRAWAL_OPEN,true)) return;
    $p->prepare('UPDATE withdrawals SET last_checked_at=UTC_TIMESTAMP() WHERE id=?')->execute([(int)$cur['id']]);
    if ($result['error'] || $result['http']<200 || $result['http']>=300 || !is_array($result['json'])) {
      $reconcileError = withdrawal_gateway_error_message($result);
      $p->prepare('UPDATE withdrawals SET gateway_message=? WHERE id=?')->execute([substr($reconcileError,0,255),(int)$cur['id']]);
      return;
    }
    withdrawal_apply_verified($p,$result['json']);
  });
  if ($reconcileError !== null) fail(502,'gateway_error',$reconcileError);
  return withdrawal_row(db(),$order);
}