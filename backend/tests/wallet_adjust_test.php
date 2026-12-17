<?php
declare(strict_types=1);
if (PHP_SAPI !== 'cli') exit;

$name = getenv('PB_TEST_DB_NAME') ?: 'powerbank_wallet_adjust_test';
if (!preg_match('/^[a-zA-Z0-9_]+_test$/', $name)) {
  throw new RuntimeException('Use an isolated _test database');
}

function app_config(): array {
  global $name;
  return ['db' => ['host' => '127.0.0.1', 'port' => (int)(getenv('PB_TEST_DB_PORT') ?: 33307), 'name' => $name, 'user' => 'root', 'pass' => '']];
}

require dirname(__DIR__) . '/api/v1/helpers/response.php';
require dirname(__DIR__) . '/api/v1/config/database.php';
require dirname(__DIR__) . '/api/v1/services/ledger.php';

$passed = 0;
function check(bool $ok, string $rule): void {
  global $passed;
  if (!$ok) throw new RuntimeException($rule);
  $passed++;
}

// Pure wallet adjustment rules (run cleanly without MySQL)
$creditDep = compute_admin_wallet_adjustment(10000, 25000, 'credit', 'deposit', 50000);
check($creditDep['ok'] === true && $creditDep['depositPaise'] === 60000 && $creditDep['withdrawablePaise'] === 25000, 'Credits only deposit bucket');

$creditWdr = compute_admin_wallet_adjustment(10000, 25000, 'credit', 'withdrawable', 15000);
check($creditWdr['ok'] === true && $creditWdr['depositPaise'] === 10000 && $creditWdr['withdrawablePaise'] === 40000, 'Credits only withdrawable bucket');

$debitDep = compute_admin_wallet_adjustment(10000, 25000, 'debit', 'deposit', 4000);
check($debitDep['ok'] === true && $debitDep['depositPaise'] === 6000 && $debitDep['withdrawablePaise'] === 25000, 'Debits only deposit bucket');

$debitWdr = compute_admin_wallet_adjustment(10000, 25000, 'debit', 'withdrawable', 25000);
check($debitWdr['ok'] === true && $debitWdr['depositPaise'] === 10000 && $debitWdr['withdrawablePaise'] === 0, 'Allows draining withdrawable bucket down to zero');

$overDep = compute_admin_wallet_adjustment(10000, 50000, 'debit', 'deposit', 15000);
check($overDep['ok'] === false && $overDep['code'] === 'insufficient_balance', 'Blocks deposit debit exceeding deposit balance even when withdrawable is higher');

$overWdr = compute_admin_wallet_adjustment(50000, 10000, 'debit', 'withdrawable', 15000);
check($overWdr['ok'] === false && $overWdr['code'] === 'insufficient_balance', 'Blocks withdrawable debit exceeding withdrawable balance');

$badAmount = compute_admin_wallet_adjustment(10000, 10000, 'credit', 'deposit', 0);
check($badAmount['ok'] === false && $badAmount['code'] === 'validation', 'Rejects zero/non-positive adjustment amount');

$badDir = compute_admin_wallet_adjustment(10000, 10000, 'transfer', 'deposit', 500);
check($badDir['ok'] === false && $badDir['code'] === 'validation', 'Rejects unknown direction');

$badBucket = compute_admin_wallet_adjustment(10000, 10000, 'credit', 'bonus', 500);
check($badBucket['ok'] === false && $badBucket['code'] === 'validation', 'Rejects unknown bucket');

if (in_array('--with-db', $argv, true)) {
  $p = db();
  if ($p->query('SHOW TABLES')->fetchColumn()) throw new RuntimeException('Test database must be empty');
  foreach (['001_schema.sql', '005_money_mxpay.sql', '011_joining_bonus.sql', '012_gift_codes.sql'] as $file) {
    $p->exec((string)file_get_contents(dirname(__DIR__) . '/database/migrations/' . $file));
  }
  $p->prepare('INSERT INTO users (id, public_id, full_name, mobile, password_hash) VALUES (?, ?, ?, ?, ?)')
    ->execute([1, 'TEST0001', 'Wallet Tester', '9000000099', password_hash('local-test-only', PASSWORD_DEFAULT)]);
  ensure_wallet($p, 1);

  $r1 = admin_adjust_user_wallet(1, 'credit', 'deposit', 50000, 'Manual bonus');
  check((int)$r1['walletRow']['deposit_paise'] === 50000 && (int)$r1['walletRow']['withdrawable_paise'] === 0, 'DB credit adds to deposit_paise only');
  check($r1['txRow']['type'] === 'admin_adjust' && $r1['txRow']['bucket'] === 'deposit' && $r1['txRow']['direction'] === 'credit', 'Records deposit credit in wallet_transactions');

  $r2 = admin_adjust_user_wallet(1, 'credit', 'withdrawable', 20000, 'Support credit');
  check((int)$r2['walletRow']['deposit_paise'] === 50000 && (int)$r2['walletRow']['withdrawable_paise'] === 20000, 'DB credit adds to withdrawable_paise only');

  $r3 = admin_adjust_user_wallet(1, 'debit', 'deposit', 15000, 'Correction');
  check((int)$r3['walletRow']['deposit_paise'] === 35000 && $r3['txRow']['direction'] === 'debit' && $r3['txRow']['bucket'] === 'deposit', 'DB debit subtracts from deposit_paise cleanly');

  $rejected = false;
  try { admin_adjust_user_wallet(1, 'debit', 'withdrawable', 25000); } catch (ApiError $e) {
    $rejected = $e->status === 422 && $e->errCode === 'insufficient_balance';
  }
  check($rejected, 'Blocks overdraft debit in transaction');
}

echo "OK ($passed assertions)\n";

