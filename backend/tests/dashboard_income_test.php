<?php
declare(strict_types=1);
if (PHP_SAPI !== 'cli') exit;

$name = getenv('PB_TEST_DB_NAME') ?: 'powerbank_dashboard_test';
if (!preg_match('/^[a-zA-Z0-9_]+_test$/', $name)) {
  throw new RuntimeException('Use an isolated _test database');
}

function app_config(): array {
  global $name;
  return ['db' => ['host' => '127.0.0.1', 'port' => (int)(getenv('PB_TEST_DB_PORT') ?: 33307), 'name' => $name, 'user' => 'root', 'pass' => '']];
}

require dirname(__DIR__) . '/api/v1/config/database.php';
require dirname(__DIR__) . '/api/v1/services/ledger.php';
require dirname(__DIR__) . '/api/v1/services/downline.php';
require dirname(__DIR__) . '/api/v1/controllers/UserController.php';

$passed = 0;
function check(bool $ok, string $rule): void {
  global $passed;
  if (!$ok) throw new RuntimeException($rule);
  $passed++;
}

// IST calendar day window: 2026-12-02 IST spans 2026-12-01 18:30:00 UTC .. 2026-12-02 18:30:00 UTC
$tsBeforeIstMidnight = strtotime('2026-12-02 18:29:59 UTC');
$boundsDec2 = ist_day_utc_bounds($tsBeforeIstMidnight);
check($boundsDec2['start'] === '2026-12-01 18:30:00' && $boundsDec2['end'] === '2026-12-02 18:30:00', 'IST window starts and ends at 18:30 UTC');

$tsAtIstMidnight = strtotime('2026-12-02 18:30:00 UTC');
$boundsDec3 = ist_day_utc_bounds($tsAtIstMidnight);
check($boundsDec3['start'] === '2026-12-02 18:30:00' && $boundsDec3['end'] === '2026-12-03 18:30:00', 'Midnight IST flips cleanly to next calendar day');

$rows = [
  ['type' => 'earning', 'direction' => 'credit', 'status' => 'success', 'amount_paise' => 5000, 'created_at' => '2026-12-01 18:30:00'],
  ['type' => 'referral', 'direction' => 'credit', 'status' => 'success', 'amount_paise' => 1200, 'created_at' => '2026-12-02 10:00:00'],
  ['type' => 'joining_bonus', 'direction' => 'credit', 'status' => 'success', 'amount_paise' => 11000, 'created_at' => '2026-12-02 12:00:00'],
  ['type' => 'gift_code', 'direction' => 'credit', 'status' => 'success', 'amount_paise' => 2500, 'created_at' => '2026-12-02 18:29:59'],
  ['type' => 'deposit', 'bucket' => 'deposit', 'direction' => 'credit', 'status' => 'success', 'amount_paise' => 50000, 'created_at' => '2026-12-02 09:00:00'],
  ['type' => 'admin_adjust', 'bucket' => 'deposit', 'direction' => 'credit', 'status' => 'success', 'amount_paise' => 40000, 'created_at' => '2026-12-02 09:02:00'],
  ['type' => 'admin_adjust', 'bucket' => 'withdrawable', 'direction' => 'credit', 'status' => 'success', 'amount_paise' => 1500, 'created_at' => '2026-12-02 09:03:00'],
  ['type' => 'refund', 'direction' => 'credit', 'status' => 'success', 'amount_paise' => 10000, 'created_at' => '2026-12-02 09:05:00'],
  ['type' => 'withdrawal', 'direction' => 'debit', 'status' => 'success', 'amount_paise' => 10000, 'created_at' => '2026-12-02 11:00:00'],
  ['type' => 'earning', 'direction' => 'credit', 'status' => 'pending', 'amount_paise' => 99900, 'created_at' => '2026-12-02 11:30:00'],
  ['type' => 'earning', 'direction' => 'credit', 'status' => 'success', 'amount_paise' => 8800, 'created_at' => '2026-12-01 18:29:59'],
  ['type' => 'earning', 'direction' => 'credit', 'status' => 'success', 'amount_paise' => 7700, 'created_at' => '2026-12-02 18:30:00'],
];
check(sum_daily_income_paise($rows, $boundsDec2) === 21200, 'Sums credited income (including withdrawable adjustments) while excluding deposit adjustments');

if (in_array('--with-db', $argv, true)) {
  $p = db();
  if ($p->query('SHOW TABLES')->fetchColumn()) throw new RuntimeException('Test database must be empty');
  foreach (['001_schema.sql', '005_money_mxpay.sql', '007_referral_commissions.sql', '011_joining_bonus.sql', '012_gift_codes.sql'] as $file) {
    $p->exec((string)file_get_contents(dirname(__DIR__) . '/database/migrations/' . $file));
  }
  $u = $p->prepare('INSERT INTO users (id, public_id, full_name, mobile, password_hash) VALUES (?, ?, ?, ?, ?)');
  $u->execute([1, 'PB315592', 'Riyaj', '9000000001', password_hash('local-test-only', PASSWORD_DEFAULT)]);
  ensure_wallet($p, 1);

  $p->prepare("INSERT INTO wallet_transactions (public_id, user_id, type, bucket, direction, amount_paise, balance_after_paise, ref_id, status, note, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)")
    ->execute(['TX1', 1, 'earning', 'withdrawable', 'credit', 5000, 5000, 'INV1', 'success', 'Daily earning', '2026-12-02 10:00:00']);
  $p->prepare("INSERT INTO wallet_transactions (public_id, user_id, type, bucket, direction, amount_paise, balance_after_paise, ref_id, status, note, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)")
    ->execute(['TX2', 1, 'deposit', 'deposit', 'credit', 20000, 25000, 'DEP1', 'success', 'Deposit excluded', '2026-12-02 10:05:00']);
  $p->prepare("INSERT INTO wallet_transactions (public_id, user_id, type, bucket, direction, amount_paise, balance_after_paise, ref_id, status, note, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)")
    ->execute(['TX3', 1, 'admin_adjust', 'deposit', 'credit', 30000, 55000, 'ADJ1', 'success', 'Deposit adjustment excluded', '2026-12-02 10:06:00']);

  check(user_today_income_paise($p, 1, strtotime('2026-12-02 12:00:00 UTC')) === 5000, 'DB today income excludes deposits and deposit adjustments');
}

echo "ALL $passed DASHBOARD INCOME ASSERTIONS PASSED\n";

