<?php
declare(strict_types=1);
if (PHP_SAPI !== 'cli') exit;

function app_config(): array {
  return [
    'jwt_secret' => '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    'mxpay' => [
      'api_key' => 'cfg_mxpay_secret_9876',
      'chid' => 'CH99',
      'base_url' => 'https://mxpay.one',
      'webhook_token' => 'CHANGE_ME_RANDOM_HEX',
    ],
    'sms' => [
      'provider' => 'log',
      'blacksms' => ['api_key' => 'CHANGE_ME', 'sender_id' => 'YOUR_SENDER_ID', 'route' => 1],
    ],
  ];
}

function db(): PDO {
  throw new RuntimeException('DB should not be called in unit test');
}

require dirname(__DIR__) . '/api/v1/helpers/response.php';
require dirname(__DIR__) . '/api/v1/helpers/jwt.php';
require dirname(__DIR__) . '/api/v1/helpers/crypto.php';
require dirname(__DIR__) . '/api/v1/services/platform_settings.php';

$passed = 0;
function check(bool $ok, string $rule): void {
  global $passed;
  if (!$ok) throw new RuntimeException("Assertion failed: $rule");
  $passed++;
}

$plain = 'mx_live_secret_token_4321';
$c1 = secret_encrypt($plain, 'mxpay_api_key');
$c2 = secret_encrypt($plain, 'mxpay_api_key');
check(str_starts_with($c1, 'enc:v1:'), 'Ciphertext uses enc:v1 prefix');
check($c1 !== $c2, 'Random IV creates distinct ciphertexts');
check(!str_contains($c1, $plain), 'Ciphertext does not contain plaintext');
check(secret_decrypt($c1, 'mxpay_api_key') === $plain, 'Decrypt restores exact secret');

$wrongContextFailed = false;
try {
  secret_decrypt($c1, 'sms_api_key');
} catch (RuntimeException $e) {
  $wrongContextFailed = true;
}
check($wrongContextFailed, 'AAD rejects ciphertext moved to another setting key');

$tampered = substr($c1, 0, -2) . (str_ends_with($c1, 'AA') ? 'BB' : 'AA');
$tamperFailed = false;
try {
  secret_decrypt($tampered, 'mxpay_api_key');
} catch (RuntimeException $e) {
  $tamperFailed = true;
}
check($tamperFailed, 'Tampered AES-GCM ciphertext fails authentication');

$smsEnc = secret_encrypt('bsms_prod_key_7788', 'sms_api_key');
$rows = [
  'site_name' => 'Fruitgo',
  'mxpay_api_key' => $c1,
  'sms_api_key' => $smsEnc,
  'sms_provider' => 'blacksms',
];

$mx = platform_secret_resolved('mxpay_api_key', $rows);
check($mx['source'] === 'database_encrypted' && $mx['value'] === $plain && $mx['masked'] === '••••4321', 'DB encrypted secret resolves with mask');

$wh = platform_secret_resolved('mxpay_webhook_token', $rows);
check($wh['source'] === 'not_configured' && !$wh['configured'] && $wh['value'] === '', 'Placeholder webhook token reports not_configured');

$fallbackOnly = platform_secret_resolved('mxpay_api_key', []);
check($fallbackOnly['source'] === 'server_config' && $fallbackOnly['value'] === 'cfg_mxpay_secret_9876' && $fallbackOnly['masked'] === '••••9876', 'Empty DB falls back to config.php');

$payload = platform_settings_response_payload($rows);
check(!isset($payload['settings']['mxpay_api_key']) && !isset($payload['settings']['sms_api_key']), 'Secret keys excluded from plaintext settings map');
check(!str_contains(json_encode($payload), 'enc:v1:') && !str_contains(json_encode($payload), $plain) && !str_contains(json_encode($payload), 'bsms_prod_key_7788'), 'API payload leaks neither plaintext nor ciphertext');
check($payload['secrets']['mxpay_api_key']['source'] === 'database_encrypted' && $payload['secrets']['mxpay_api_key']['masked'] === '••••4321', 'Secrets metadata reports masked database_encrypted status');
check($payload['secrets']['sms_api_key']['source'] === 'database_encrypted' && $payload['secrets']['sms_api_key']['masked'] === '••••7788', 'SMS secret metadata reports masked database_encrypted status');
check($payload['settings']['mxpay_chid'] === 'CH99' && $payload['settings']['sms_provider'] === 'blacksms', 'Plaintext gateway & SMS config resolves DB over fallback');

echo "ALL $passed SETTINGS CRYPTO ASSERTIONS PASSED\n";

