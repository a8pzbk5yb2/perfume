<?php
declare(strict_types=1);
if (PHP_SAPI !== 'cli') { http_response_code(403); exit; }

$cfg = ['mxpay' => ['payout_debug_log' => false, 'webhook_token' => 'test_webhook_token_1234']];
function app_config(): array { global $cfg; return $cfg; }
function mxpay_verify_webhook_token(string $token): void {
  $expected = (string)(app_config()['mxpay']['webhook_token'] ?? '');
  if ($expected === '' || !hash_equals($expected, $token)) {
    fail(403, 'forbidden', 'Invalid webhook token');
  }
}

require dirname(__DIR__) . '/api/v1/helpers/response.php';
require dirname(__DIR__) . '/api/v1/middleware/auth.php';
require dirname(__DIR__) . '/api/v1/middleware/maintenance.php';
require dirname(__DIR__) . '/api/v1/controllers/WebhookController.php';

$passed = 0;
function check(bool $condition, string $rule): void {
  global $passed;
  if (!$condition) throw new RuntimeException('FAIL: ' . $rule);
  $passed++;
}
function rejects(callable $fn, string $code): bool {
  try { $fn(); } catch (ApiError $e) { return $e->errCode === $code; }
  return false;
}

// 1. CSRF and maintenance exemptions for the authenticated debug route only
$_SERVER['REQUEST_METHOD'] = 'POST';
$_SERVER['REQUEST_URI'] = '/api/v1/webhooks/mxpay/payout-debug/test_webhook_token_1234';
$_COOKIE = [];
unset($_SERVER['HTTP_X_CSRF_TOKEN']);
require_csrf();
$passed++;
check(maintenance_exempt('/webhooks/mxpay/payout-debug/test_webhook_token_1234'), 'Maintenance allows debug webhook with token');
check(!maintenance_exempt('/webhooks/mxpay/payout-debug/token/extra'), 'No extra path bypass under maintenance');

$tmpDir = sys_get_temp_dir() . DIRECTORY_SEPARATOR . 'pb_payout_debug_test_' . bin2hex(random_bytes(4));
$logFile = $tmpDir . DIRECTORY_SEPARATOR . 'mxpay-payout-callback.txt';

try {
  // 2. Reject invalid token before checking feature flag or writing
  $cfg['mxpay']['payout_debug_log'] = true;
  check(rejects(fn() => webhook_mxpay_payout_debug('wrong-token'), 'forbidden'), 'Invalid token returns 403');
  check(!is_file($logFile), 'Invalid token never writes log file');

  // 3. Disabled by default when flag is false
  $cfg['mxpay']['payout_debug_log'] = false;
  check(rejects(fn() => mxpay_payout_debug_capture('{}', [], [], ['REQUEST_METHOD' => 'POST'], $logFile), 'not_found'), 'Disabled debug flag returns 404');

  // 4. Reject oversized payloads
  $cfg['mxpay']['payout_debug_log'] = true;
  check(rejects(fn() => mxpay_payout_debug_capture(str_repeat('a', 65537), [], [], ['REQUEST_METHOD' => 'POST'], $logFile), 'too_large'), 'Rejects payloads over 64 KiB');

  // 5. Captures JSON POST while redacting sensitive secrets/bank data
  $rawJson = json_encode([
    'order_id' => 'WDRTEST001',
    'status' => 'SUCCESS',
    'amount' => '248.16',
    'transaction_id' => 'UTR778899',
    'api_key' => 'DO_NOT_LOG_API_KEY',
    'account_number' => '987654321012',
    'accountNumber' => '112233445566',
    'ifsc' => 'PYTM0123456',
    'account_name' => 'Test Holder',
  ], JSON_UNESCAPED_SLASHES);
  $sig = str_repeat('ab', 32);
  $res = mxpay_payout_debug_capture(
    $rawJson,
    ['token' => 'QUERY_SECRET_SHOULD_HIDE', 'source' => 'mxpay'],
    [],
    [
      'REQUEST_METHOD' => 'POST',
      'CONTENT_TYPE' => 'application/json',
      'HTTP_X_MXPAY_SIGNATURE' => $sig,
      'HTTP_COOKIE' => 'pb_at=SENSITIVE_COOKIE',
    ],
    $logFile
  );
  check($res['logged'] === true && $res['format'] === 'json', 'JSON callback logged');

  // 6. Captures urlencoded POST and GET callbacks with exact status casing
  $res2 = mxpay_payout_debug_capture(
    'order_id=WDRTEST002&status=failed&amount=248.16&message=Invalid+IFSC',
    [],
    [],
    ['REQUEST_METHOD' => 'POST', 'CONTENT_TYPE' => 'application/x-www-form-urlencoded'],
    $logFile
  );
  check($res2['format'] === 'raw_urlencoded', 'Form urlencoded callback logged');

  $res3 = mxpay_payout_debug_capture(
    '',
    ['order_id' => 'WDRTEST003', 'status' => 'Pending'],
    [],
    ['REQUEST_METHOD' => 'GET'],
    $logFile
  );
  check($res3['format'] === 'empty', 'GET query callback logged');

  check(is_file($logFile), 'Log txt file created');
  $txt = (string)file_get_contents($logFile);
  foreach (['WDRTEST001', 'SUCCESS', '248.16', 'UTR778899', 'HTTP_X_MXPAY_SIGNATURE', 'len=64, hex=true', 'WDRTEST002', 'failed', 'Invalid IFSC', 'WDRTEST003', 'Pending'] as $needle) {
    check(str_contains($txt, $needle), "Log preserves $needle");
  }
  foreach (['DO_NOT_LOG_API_KEY', '987654321012', '112233445566', 'PYTM0123456', 'Test Holder', 'QUERY_SECRET_SHOULD_HIDE', $sig, 'SENSITIVE_COOKIE'] as $secret) {
    check(!str_contains($txt, $secret), "Log redacts $secret");
  }
} finally {
  if (is_file($logFile)) @unlink($logFile);
  if (is_dir($tmpDir)) @rmdir($tmpDir);
}

echo "ALL $passed PAYOUT DEBUG WEBHOOK ASSERTIONS PASSED\n";
