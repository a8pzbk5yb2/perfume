<?php
declare(strict_types=1);
if (PHP_SAPI !== 'cli') { http_response_code(403); exit; }

$cfg = [
  'mxpay' => [
    'payout_verification_confirmed' => false,
    'payout_callback_auth' => '',
    'payout_callback_url' => 'https://fruitgo.co/api/public/v1/mxpay/callback',
    'payout_status_path' => '',
    'payout_success_values' => ['success'],
    'payout_failure_values' => ['failed'],
    'payout_processing_values' => ['PROCESSING'],
  ],
];
function app_config(): array { global $cfg; return $cfg; }
function mxpay_verify_webhook_token(string $token): void {}

require dirname(__DIR__) . '/api/v1/helpers/response.php';
require dirname(__DIR__) . '/api/v1/services/withdrawals.php';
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

// 1. Payload parsing across $_POST form-data, urlencoded raw, and JSON
$postPayload = mxpay_parse_webhook_payload('', [
  'order_id' => 'ORD123456',
  'payamount' => '5000',
  'status' => 'success',
  'tradeId' => 'TXN987654321',
  'bank_name' => 'HDFC Bank',
  'acc_number' => '123456789012',
  'acc_name' => 'Rahul Sharma',
  'ifsc' => 'HDFC0001234',
]);
check(($postPayload['order_id'] ?? '') === 'ORD123456' && ($postPayload['tradeId'] ?? '') === 'TXN987654321', 'Parses POST form payload from $_POST fallback');

$rawFormPayload = mxpay_parse_webhook_payload('order_id=ORD2&payamount=248.16&status=failed&tradeId=TXN2', []);
check(($rawFormPayload['payamount'] ?? '') === '248.16' && ($rawFormPayload['status'] ?? '') === 'failed', 'Parses x-www-form-urlencoded body');

$jsonPayload = mxpay_parse_webhook_payload('{"order_id":"ORD3","payamount":"500","status":"success","tradeId":"TXN3"}', []);
check(($jsonPayload['order_id'] ?? '') === 'ORD3', 'Parses JSON body');

// 2. Confirmed lowercase MXPay status strings
check(withdrawal_verified_status(['status' => 'success']) === 'SUCCESS', 'Maps lowercase success when configured');
check(withdrawal_verified_status(['status' => 'failed']) === 'FAILED', 'Maps lowercase failed when configured');
check(withdrawal_verified_status(['status' => true]) === 'API_UNKNOWN', 'Boolean true remains uncertain');
check(withdrawal_verified_status(['status' => 'unexpected']) === 'API_UNKNOWN', 'Unknown string stays uncertain');

// 3. MXPay payamount & tradeId field extraction + legacy compatibility
$mxSuccess = withdrawal_callback_fields($postPayload);
check($mxSuccess['net_paise'] === 500000, 'Extracts integer paise from MXPay payamount');
check($mxSuccess['status'] === 'SUCCESS', 'Maps MXPay success status');
check($mxSuccess['transaction_id'] === 'TXN987654321', 'Extracts gateway tradeId into transaction_id');
check($mxSuccess['reason'] === 'Payment successful', 'Supplies default success reason when message absent');

$mxFailed = withdrawal_callback_fields([
  'order_id' => 'ORD123456',
  'payamount' => ' 248.16 ',
  'status' => 'failed',
  'tradeId' => 'TXN_FAIL_01',
]);
check($mxFailed['net_paise'] === 24816 && $mxFailed['status'] === 'FAILED' && $mxFailed['transaction_id'] === 'TXN_FAIL_01', 'Trims payamount and extracts failed MXPay payload');

$legacy = withdrawal_callback_fields(['order_id' => 'ORD4', 'amount' => '950', 'status' => 'success', 'transaction_id' => 'TX-1', 'message' => 'Done']);
check($legacy['net_paise'] === 95000 && $legacy['transaction_id'] === 'TX-1' && $legacy['reason'] === 'Done', 'Preserves amount and transaction_id compatibility');

check(rejects(fn() => withdrawal_callback_fields(['amount' => '500', 'payamount' => '600', 'status' => 'success']), 'amount_mismatch'), 'Rejects conflicting amount vs payamount');
check(rejects(fn() => withdrawal_callback_fields(['payamount' => '1e3', 'status' => 'success']), 'validation'), 'Rejects scientific notation payamount');

// 4. Fail-closed readiness and status-query contract without payout_status_path
check(rejects(fn() => withdrawal_gateway_ready(), 'payout_verification_unconfigured'), 'Blocks approval before verification confirmed');

$cfg['mxpay']['payout_verification_confirmed'] = true;
$cfg['mxpay']['payout_callback_auth'] = 'callback_token';
putenv('MXPAY_API_KEY=isolated-test-api-key');
putenv('MXPAY_PAYOUT_CALLBACK_SECRET=isolated-callback-token');
$ready = withdrawal_gateway_ready();
check($ready['payout_callback_auth'] === 'callback_token' && $ready['payout_api_key'] === 'isolated-test-api-key', 'Allows callback_token readiness even without status path');
check(rejects(fn() => withdrawal_reconcile('WDRTEST1'), 'status_api_unconfigured'), 'Reconciliation fails closed when payout_status_path is empty');

// 5. Token callback authentication check
$_GET['token'] = 'wrong-token';
check(rejects(fn() => withdrawal_callback_auth('raw'), 'forbidden'), 'Rejects invalid callback token');
$_GET['token'] = 'isolated-callback-token';
withdrawal_callback_auth('raw');
$passed++;

// 6. Sanitizes and surfaces MXPay initiation / HTTP errors without leaking keys
$errJson = withdrawal_gateway_error_message([
  'http' => 400,
  'error' => null,
  'json' => ['status' => false, 'message' => 'Insufficient balance for key 7EB404D1-4F46BE59-2B1D904B-CCBA28FD-523DCDEC-6C2ED502'],
]);
check(str_contains($errJson, 'Insufficient balance') && str_contains($errJson, 'HTTP 400'), 'Surfaces MXPay error message and HTTP code');
check(!str_contains($errJson, '7EB404D1'), 'Redacts dash-separated API keys in error messages');

$errUserIp = withdrawal_gateway_error_message([
  'http' => 200,
  'error' => null,
  'json' => ['status' => false, 'message' => 'Invalid API KEY', 'user_ip' => '103.21.244.10'],
]);
check(str_contains($errUserIp, 'Invalid API KEY') && str_contains($errUserIp, 'Server IP: 103.21.244.10'), 'Surfaces MXPay user_ip field when message omits IP');

$errIllegalIp = withdrawal_gateway_error_message([
  'http' => 200,
  'error' => null,
  'json' => [
    'status' => false,
    'message' => 'Illegal IP address (103.21.244.10). Please whitelist your IP in your profile or contact support.',
    'Your Server IP' => '103.21.244.10',
  ],
]);
check(
  str_contains($errIllegalIp, '103.21.244.10') && substr_count($errIllegalIp, '103.21.244.10') === 1,
  'Does not duplicate IP already present inside MXPay message'
);

$errTransport = withdrawal_gateway_error_message(['http' => 0, 'error' => 'transport_error_28', 'json' => null]);
check(str_contains($errTransport, 'transport_error_28'), 'Surfaces transport error details');

$errHttp = withdrawal_gateway_error_message(['http' => 502, 'error' => null, 'json' => null]);
check(str_contains($errHttp, 'HTTP 502'), 'Surfaces HTTP code on unreadable gateway response');

// 7. Pre-gateway approval checks keep status PENDING_ADMIN_APPROVAL on invalid fields / IFSC / < ₹100 net
$validBank = ['bank_name' => 'HDFC Bank', 'account_number' => '123456789012', 'account_name' => 'Rahul Sharma', 'ifsc' => 'HDFC0001234'];
withdrawal_approve_preflight(['net_paise' => 10000], $validBank);
$passed++;
check(rejects(fn() => withdrawal_approve_preflight(['net_paise' => 10000], array_replace($validBank, ['bank_name' => '  '])), 'validation'), 'Rejects blank bank field before gateway call');
check(rejects(fn() => withdrawal_approve_preflight(['net_paise' => 10000], array_replace($validBank, ['ifsc' => 'BADIFSC'])), 'invalid_ifsc'), 'Rejects invalid IFSC pattern before gateway call');
check(rejects(fn() => withdrawal_approve_preflight(['net_paise' => 9400], $validBank), 'below_gateway_minimum'), 'Rejects net payout under MXPay ₹100 minimum before gateway call');

// 8. User-facing text sanitizer removes MXPay branding while keeping non-empty status guidance
$safeErr = user_safe_payment_text('MXPay error: Insufficient funds (HTTP 200). Funds remain locked; verify status before any action.', 'API_UNKNOWN');
check(!preg_match('/mxpay/i', $safeErr) && str_contains($safeErr, 'verification'), 'Sanitizes MXPay API_UNKNOWN diagnostics for users');
$safeAccepted = user_safe_payment_text('MXPay accepted payout; awaiting verified final confirmation', 'PROCESSING');
check($safeAccepted === 'Payout accepted; awaiting verified final confirmation', 'Sanitizes legacy MXPay accepted message');
$safeDeposit = user_safe_payment_text('MxPay deposit confirmed');
check($safeDeposit === 'Deposit confirmed', 'Sanitizes legacy MxPay deposit confirmation note');

echo "ALL $passed MXPAY CALLBACK CONTRACT ASSERTIONS PASSED\n";

