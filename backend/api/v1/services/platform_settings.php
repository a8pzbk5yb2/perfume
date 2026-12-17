<?php
declare(strict_types=1);

/** Encrypted and runtime-configurable gateway/SMS setting definitions. */
const PLATFORM_SECRET_SPECS = [
  'mxpay_api_key' => ['section' => 'mxpay', 'key' => 'api_key', 'placeholders' => ['CHANGE_ME']],
  'mxpay_webhook_token' => ['section' => 'mxpay', 'key' => 'webhook_token', 'placeholders' => ['CHANGE_ME_RANDOM_HEX', 'CHANGE_ME']],
  'sms_api_key' => ['section' => 'sms', 'sub' => 'blacksms', 'key' => 'api_key', 'placeholders' => ['CHANGE_ME']],
];

const PLATFORM_GATEWAY_PLAIN_KEYS = ['mxpay_chid', 'mxpay_base_url', 'sms_provider', 'sms_sender_id', 'sms_route'];

function platform_settings_raw_map(?PDO $p = null): array {
  $pdo = $p ?? db();
  $rows = $pdo->query('SELECT setting_key, setting_value FROM platform_settings')->fetchAll();
  $out = [];
  foreach ($rows as $r) {
    $out[(string)$r['setting_key']] = (string)$r['setting_value'];
  }
  return $out;
}

function platform_config_fallback(string $key): string {
  $cfg = app_config();
  return match ($key) {
    'mxpay_api_key' => clean_placeholder((string)($cfg['mxpay']['api_key'] ?? ''), ['CHANGE_ME']),
    'mxpay_webhook_token' => clean_placeholder((string)($cfg['mxpay']['webhook_token'] ?? ''), ['CHANGE_ME_RANDOM_HEX', 'CHANGE_ME']),
    'mxpay_chid' => clean_placeholder((string)($cfg['mxpay']['chid'] ?? ''), ['CHANGE_ME']),
    'mxpay_base_url' => trim((string)($cfg['mxpay']['base_url'] ?? 'https://mxpay.one')) ?: 'https://mxpay.one',
    'sms_provider' => trim((string)($cfg['sms']['provider'] ?? 'log')) ?: 'log',
    'sms_api_key' => clean_placeholder((string)($cfg['sms']['blacksms']['api_key'] ?? ''), ['CHANGE_ME']),
    'sms_sender_id' => clean_placeholder((string)($cfg['sms']['blacksms']['sender_id'] ?? ''), ['YOUR_SENDER_ID', 'CHANGE_ME']),
    'sms_route' => (string)(int)($cfg['sms']['blacksms']['route'] ?? 1),
    default => '',
  };
}

function clean_placeholder(string $val, array $placeholders): string {
  $t = trim($val);
  return ($t === '' || in_array($t, $placeholders, true)) ? '' : $t;
}

/** Resolves an encrypted secret from DB first, falling back to config.php. */
function platform_secret_resolved(string $key, ?array $rows = null): array {
  $map = $rows ?? platform_settings_raw_map();
  $stored = $map[$key] ?? null;
  if (is_string($stored) && $stored !== '') {
    try {
      $plain = secret_decrypt($stored, $key);
      if ($plain !== '') {
        return ['value' => $plain, 'source' => 'database_encrypted', 'configured' => true, 'masked' => secret_mask($plain)];
      }
    } catch (Throwable $e) {
      log_error($e);
      return ['value' => '', 'source' => 'not_configured', 'configured' => false, 'masked' => ''];
    }
  }
  $fallback = platform_config_fallback($key);
  if ($fallback !== '') {
    return ['value' => $fallback, 'source' => 'server_config', 'configured' => true, 'masked' => secret_mask($fallback)];
  }
  return ['value' => '', 'source' => 'not_configured', 'configured' => false, 'masked' => ''];
}

/** Resolves a non-secret setting from DB first, falling back to config.php. */
function platform_setting_resolved(string $key, ?array $rows = null): string {
  $map = $rows ?? platform_settings_raw_map();
  $stored = $map[$key] ?? null;
  if (is_string($stored) && trim($stored) !== '') return trim($stored);
  return platform_config_fallback($key);
}

/** Builds safe admin API response: never leaks encrypted ciphertexts or plaintext secrets. */
function platform_settings_response_payload(?array $rows = null): array {
  $map = $rows ?? platform_settings_raw_map();
  $settings = [];
  foreach ($map as $k => $v) {
    if (array_key_exists($k, PLATFORM_SECRET_SPECS)) continue;
    $settings[$k] = $v;
  }
  foreach (PLATFORM_GATEWAY_PLAIN_KEYS as $k) {
    if (!array_key_exists($k, $settings) || $settings[$k] === '') {
      $fallback = platform_config_fallback($k);
      if ($fallback !== '') $settings[$k] = $fallback;
    }
  }
  $secrets = [];
  foreach (array_keys(PLATFORM_SECRET_SPECS) as $sk) {
    $r = platform_secret_resolved($sk, $map);
    $secrets[$sk] = [
      'configured' => $r['configured'],
      'source' => $r['source'],
      'masked' => $r['masked'],
    ];
  }
  return ['settings' => $settings, 'secrets' => $secrets];
}

/** Validates and normalizes an optional support WhatsApp number or wa.me link. */
function validate_support_whatsapp(string $raw): array {
  $t = trim($raw);
  if ($t === '') return ['ok' => true, 'value' => null, 'error' => null];
  if (preg_match('#^https?://(?:wa\.me/|api\.whatsapp\.com/send\?phone=)(\d{7,15})(?:[/?&].*)?$#i', $t, $m)) {
    return ['ok' => true, 'value' => 'https://wa.me/' . $m[1], 'error' => null];
  }
  $compact = preg_replace('/[\s()-]+/', '', $t) ?? '';
  if (preg_match('/^\+?[1-9]\d{6,14}$/', $compact)) {
    return ['ok' => true, 'value' => $compact, 'error' => null];
  }
  return ['ok' => false, 'value' => null, 'error' => 'Enter a valid WhatsApp mobile number or wa.me link'];
}

/** Validates and normalizes an optional support Telegram @username or t.me link. */
function validate_support_telegram(string $raw): array {
  $t = trim($raw);
  if ($t === '') return ['ok' => true, 'value' => null, 'error' => null];
  if (preg_match('#^https?://(?:t\.me|telegram\.me)/(\+[A-Za-z0-9_-]{4,64}|[A-Za-z][A-Za-z0-9_]{3,63})/?(?:\?.*)?$#i', $t, $m)) {
    $part = $m[1];
    return ['ok' => true, 'value' => str_starts_with($part, '+') ? 'https://t.me/' . $part : '@' . $part, 'error' => null];
  }
  $handle = ltrim($t, '@');
  if (preg_match('/^[A-Za-z][A-Za-z0-9_]{3,63}$/', $handle)) {
    return ['ok' => true, 'value' => '@' . $handle, 'error' => null];
  }
  return ['ok' => false, 'value' => null, 'error' => 'Enter a valid Telegram @username or t.me link'];
}

function support_whatsapp_url(string $val): ?string {
  $t = trim($val);
  if ($t === '') return null;
  if (preg_match('#^https?://#i', $t)) return $t;
  $digits = preg_replace('/\D/', '', $t) ?? '';
  if ($digits === '') return null;
  if (strlen($digits) === 10) $digits = '91' . $digits;
  return 'https://wa.me/' . $digits;
}

function support_telegram_url(string $val): ?string {
  $t = trim($val);
  if ($t === '') return null;
  if (preg_match('#^https?://#i', $t)) return $t;
  $handle = ltrim($t, '@');
  return $handle === '' ? null : 'https://t.me/' . $handle;
}

/** Validates an optional public http/https URL (blank clears it). */
function validate_optional_http_url(string $raw, string $label): array {
  $t = trim($raw);
  if ($t === '') return ['ok' => true, 'value' => null, 'error' => null];
  if (strlen($t) > 500 || preg_match('/\s/', $t)) {
    return ['ok' => false, 'value' => null, 'error' => "$label must be a valid URL without spaces (max 500 characters)"];
  }
  if (!preg_match('#^https?://#i', $t) || filter_var($t, FILTER_VALIDATE_URL) === false || !is_string(parse_url($t, PHP_URL_HOST))) {
    return ['ok' => false, 'value' => null, 'error' => "Enter a valid http:// or https:// $label"];
  }
  return ['ok' => true, 'value' => $t, 'error' => null];
}

/** Validates an optional public PDF download URL (http/https only; blank clears it). */
function validate_pdf_url(string $raw): array {
  return validate_optional_http_url($raw, 'PDF link');
}

/** Validates an optional WhatsApp community group invite URL (http/https only; blank clears it). */
function validate_whatsapp_group_url(string $raw): array {
  return validate_optional_http_url($raw, 'WhatsApp group link');
}

/** Resolves a safe admin-configured WhatsApp group invite URL, or null when unset or invalid. */
function resolved_whatsapp_group_url(?array $rows = null): ?string {
  $map = $rows ?? platform_settings_raw_map();
  $check = validate_whatsapp_group_url((string)($map['whatsapp_group_url'] ?? ''));
  return $check['ok'] ? $check['value'] : null;
}

/** Exposes the WhatsApp group link only when the user has made a confirmed deposit. */
function community_group_url_for_deposit_status(bool $hasDeposited, ?array $rows = null): ?string {
  return $hasDeposited ? resolved_whatsapp_group_url($rows) : null;
}

/** Checks whether the user has at least one confirmed deposit in wallet totals or deposits ledger. */
function user_has_confirmed_deposit(PDO $p, int $uid, ?array $wallet = null): bool {
  if ((int)($wallet['total_deposited_paise'] ?? 0) > 0) {
    return true;
  }
  $s = $p->prepare("SELECT 1 FROM deposits WHERE user_id = ? AND status = 'success' LIMIT 1");
  $s->execute([$uid]);
  return (bool)$s->fetchColumn();
}

/** Returns the admin-configured WhatsApp group link strictly for authenticated users who have deposited. */
function user_community_group_url(PDO $p, int $uid, ?array $wallet = null): ?string {
  return community_group_url_for_deposit_status(user_has_confirmed_deposit($p, $uid, $wallet));
}

/** Public-safe support channel and PDF link configuration read from platform_settings. */
function public_support_channels(?array $rows = null): array {
  $map = $rows ?? platform_settings_raw_map();
  $whatsapp = trim((string)($map['support_whatsapp'] ?? ''));
  $telegram = trim((string)($map['support_telegram'] ?? ''));
  $contact = trim((string)($map['support_contact'] ?? ''));
  $pdfCheck = validate_pdf_url((string)($map['pdf_url'] ?? ''));
  return [
    'whatsapp' => $whatsapp,
    'whatsappUrl' => support_whatsapp_url($whatsapp),
    'telegram' => $telegram,
    'telegramUrl' => support_telegram_url($telegram),
    'supportContact' => $contact,
    'pdfUrl' => $pdfCheck['ok'] ? $pdfCheck['value'] : null,
  ];
}

