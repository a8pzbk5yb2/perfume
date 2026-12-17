<?php
declare(strict_types=1);
if (PHP_SAPI !== 'cli') { http_response_code(403); exit; }

$cfg = [
  'app_secret' => 'isolated-test-secret-key-for-unit-checks',
  'mxpay' => [
    'api_key' => '',
    'webhook_token' => '',
    'chid' => '',
    'base_url' => 'https://mxpay.one',
  ],
];
function app_config(): array { global $cfg; return $cfg; }
function db(): PDO { throw new RuntimeException('DB not expected in pure unit test'); }
function platform_settings_raw_map(?PDO $p = null): array { return []; }
function platform_secret_resolved(string $key, ?array $map = null): array { return ['configured' => false, 'source' => 'not_configured', 'value' => '', 'masked' => '']; }
function platform_setting_resolved(string $key, ?array $map = null): string { return ''; }

require_once dirname(__DIR__) . '/api/v1/helpers/response.php';
require_once dirname(__DIR__) . '/api/v1/helpers/crypto.php';
require_once dirname(__DIR__) . '/api/v1/services/ledger.php';
require_once dirname(__DIR__) . '/api/v1/services/withdrawals.php';
require_once dirname(__DIR__) . '/api/v1/services/mxpay.php';
require_once dirname(__DIR__) . '/api/v1/controllers/MoneyController.php';
require_once dirname(__DIR__) . '/api/v1/controllers/UserController.php';

$passed = 0;
function check(bool $condition, string $rule): void {
  global $passed;
  if (!$condition) throw new RuntimeException('FAIL: ' . $rule);
  $passed++;
}

// 1. User deposit formatter hides MXPay while Admin keeps MXPay method label
$depRow = [
  'order_id' => 'DEP261214001',
  'amount_paise' => 150000,
  'gateway_order_no' => 'GW100',
  'platform_id' => 'PF100',
  'payment_link' => 'https://example.test/pay',
  'status' => 'failed',
  'raw_callback' => json_encode(['adminAction' => 'failed', 'reason' => 'MxPay order expired']),
  'created_at' => '2026-12-14 08:00:00',
  'paid_at' => null,
];
$userDep = deposit_out($depRow);
check($userDep['method'] === 'UPI', 'User deposit method is UPI, never MXPay');
check(!preg_match('/mxpay/i', json_encode($userDep)), 'User deposit output contains zero MXPay mentions');
$adminDep = deposit_out($depRow, true);
check($adminDep['method'] === 'MXPay', 'Admin deposit output keeps MXPay method label');

// 2. User ledger transaction formatter scrubs historical MxPay deposit note
$txRow = [
  'tx_ref' => 'TX1001',
  'type' => 'deposit',
  'bucket' => 'deposit',
  'direction' => 'credit',
  'amount_paise' => 50000,
  'balance_after_paise' => 50000,
  'ref_id' => 'DEP261214001',
  'status' => 'success',
  'withdrawal_status' => null,
  'note' => 'MxPay deposit confirmed',
  'created_at' => '2026-12-14 08:05:00',
];
$userTx = tx_out($txRow);
check($userTx['note'] === 'Deposit confirmed', 'User ledger scrubs legacy MxPay deposit confirmed note');
check(!preg_match('/mxpay/i', (string)$userTx['note']), 'User ledger note contains no MXPay');
$adminTx = tx_out($txRow, true);
check($adminTx['note'] === 'MxPay deposit confirmed', 'Admin ledger preserves raw note');

// 3. User withdrawal formatter hides MXPay errors and accepted strings while Admin sees full diagnostics
$wProc = [
  'order_id' => 'WDR261214001',
  'user_id' => 1,
  'amount_paise' => 100000,
  'fee_basis_points' => 500,
  'fee_paise' => 5000,
  'net_paise' => 95000,
  'earned_fee_paise' => 0,
  'refunded_paise' => 0,
  'gateway_transaction_id' => 'TXN123',
  'completed_at' => null,
  'bank_name' => 'HDFC Bank',
  'account_number' => '123456789012',
  'account_name' => 'Riyaj',
  'ifsc' => 'HDFC0001234',
  'status' => 'PROCESSING',
  'gateway_message' => 'MXPay accepted payout; awaiting verified final confirmation',
  'created_at' => '2026-12-14 08:10:00',
  'reviewed_at' => '2026-12-14 08:12:00',
];
$userProc = withdrawal_out($wProc);
check($userProc['note'] === 'Payout accepted; awaiting verified final confirmation', 'User processing withdrawal removes MXPay prefix');
check(!preg_match('/mxpay/i', json_encode($userProc)), 'User processing withdrawal contains zero MXPay');

$wUnknown = array_replace($wProc, [
  'status' => 'API_UNKNOWN',
  'gateway_message' => 'MXPay error: Insufficient funds (HTTP 200, Server IP: 1.2.3.4). Funds remain locked; verify status before any action.',
]);
$userUnknown = withdrawal_out($wUnknown);
check(
  $userUnknown['note'] === 'Payout is under verification with our payment partner. Please wait for the final update.',
  'User API_UNKNOWN withdrawal hides raw MXPay error and IP diagnostics'
);
check(!preg_match('/mxpay/i', json_encode($userUnknown)), 'User API_UNKNOWN withdrawal contains zero MXPay');
$adminUnknown = withdrawal_out($wUnknown, true);
check(str_contains($adminUnknown['note'], 'MXPay error: Insufficient funds'), 'Admin withdrawal preserves raw gateway error');

// 4. Notifications scrub MXPay
$userNote = notification_out([
  'id' => 7,
  'title' => 'Withdrawal WDR261214001',
  'body' => 'MXPay transfer failed. Full amount ₹1,000 refunded; no fee charged.',
  'audience' => 'user',
  'created_at' => '2026-12-14 08:15:00',
  'is_read' => 0,
]);
check(!preg_match('/mxpay/i', json_encode($userNote)), 'User notification contains zero MXPay');

// 5. Missing gateway configuration errors thrown to user deposit creation omit MXPay
$cfgErr = null;
try {
  mxpay_cfg();
} catch (ApiError $e) {
  $cfgErr = $e->getMessage();
}
check(is_string($cfgErr) && str_contains($cfgErr, 'Payment gateway API key') && !preg_match('/mxpay/i', $cfgErr), 'Gateway config error omits MXPay');

echo "ALL $passed USER NO-MXPAY ASSERTIONS PASSED\n";

