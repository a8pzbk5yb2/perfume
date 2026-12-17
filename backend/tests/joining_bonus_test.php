<?php
declare(strict_types=1);
if (PHP_SAPI !== 'cli') exit;

$name = getenv('PB_TEST_DB_NAME') ?: 'powerbank_joining_test';
if (!preg_match('/^[a-zA-Z0-9_]+_test$/', $name)) {
  throw new RuntimeException('Use an isolated _test database');
}

function app_config(): array {
  global $name;
  return ['db' => ['host' => '127.0.0.1', 'port' => (int)(getenv('PB_TEST_DB_PORT') ?: 33307), 'name' => $name, 'user' => 'root', 'pass' => '']];
}

require dirname(__DIR__) . '/api/v1/config/database.php';
require dirname(__DIR__) . '/api/v1/services/ledger.php';
require dirname(__DIR__) . '/api/v1/helpers/validator.php';
require dirname(__DIR__) . '/api/v1/controllers/MoneyController.php';

$passed = 0;
function check(bool $ok, string $rule): void {
  global $passed;
  if (!$ok) throw new RuntimeException($rule);
  $passed++;
}

final class Result extends RuntimeException {
  public function __construct(public array $data) { parent::__construct('response'); }
}
function ok(array $data, int $status = 200): never { throw new Result($data); }
function fail(int $status, string $code, string $message, array $fields = []): never { throw new RuntimeException($code); }
function require_user(): array { return ['id' => $GLOBALS['buyer']]; }
function body(): array { return ['planId' => 1]; }
function iso_utc(?string $value): ?string { return $value === null ? null : $value . 'Z'; }
function buy(int $id): array {
  $GLOBALS['buyer'] = $id;
  try { money_investment_create(); } catch (Result $r) { return $r->data; }
}

// Pure rule assertions (always verified without requiring MySQL)
check(joining_bonus_eligible_for_purchase(1, 'active', 10000, false), 'First active positive investment qualifies');
check(!joining_bonus_eligible_for_purchase(2, 'active', 10000, false), 'Second investment never qualifies');
check(!joining_bonus_eligible_for_purchase(1, 'pending', 10000, false), 'Pending investment never qualifies');
check(!joining_bonus_eligible_for_purchase(1, 'failed', 10000, false), 'Failed investment never qualifies');
check(!joining_bonus_eligible_for_purchase(1, 'cancelled', 10000, false), 'Cancelled investment never qualifies');
check(!joining_bonus_eligible_for_purchase(1, 'active', 0, false), 'Zero-amount investment never qualifies');
check(!joining_bonus_eligible_for_purchase(1, 'active', 10000, true), 'Already awarded user never receives duplicate bonus');

if (in_array('--with-db', $argv, true)) {
  $p = db();
  if ($p->query('SHOW TABLES')->fetchColumn()) throw new RuntimeException('Test database must be empty');
  foreach (['001_schema.sql', '005_money_mxpay.sql', '011_joining_bonus.sql', '012_gift_codes.sql'] as $file) {
    $p->exec((string)file_get_contents(dirname(__DIR__) . '/database/migrations/' . $file));
  }
  $p->exec("INSERT INTO plans (id, name, display_price, display_daily, duration_days) VALUES (1, 'Test', 100, 10, 5)");
  $s = $p->prepare('INSERT INTO users (id, public_id, full_name, mobile, password_hash) VALUES (?, ?, ?, ?, ?)');
  $s->execute([1, 'TEST0001', 'First Investor', '9000000001', password_hash('local-test-only', PASSWORD_DEFAULT)]);
  ensure_wallet($p, 1);
  $p->prepare('UPDATE wallets SET deposit_paise = 50000 WHERE user_id = 1')->execute();

  check(joining_bonus_eligible($p, 1), 'Fresh user with 0 investments is eligible');
  $r1 = buy(1);
  check(($r1['joiningBonus']['credited'] ?? false) === true && ($r1['joiningBonus']['amount'] ?? 0) === 110, 'First purchase returns credited ₹110 joiningBonus');
  check($r1['wallet']['withdrawableBalance'] === 110.0 && $r1['wallet']['depositBalance'] === 400.0, 'First purchase deducts ₹100 deposit and credits ₹110 withdrawable');
  check(!joining_bonus_eligible($p, 1), 'User becomes ineligible immediately after first purchase');
  check((int)$p->query("SELECT COUNT(*) FROM wallet_transactions WHERE user_id = 1 AND type = 'joining_bonus'")->fetchColumn() === 1, 'Ledger records 1 joining_bonus transaction');

  $r2 = buy(1);
  check(($r2['joiningBonus']['credited'] ?? true) === false && $r2['wallet']['withdrawableBalance'] === 110.0, 'Second purchase never credits duplicate joining bonus');
  check((int)$p->query('SELECT COUNT(*) FROM joining_bonuses WHERE user_id = 1')->fetchColumn() === 1, 'Only 1 joining_bonuses row exists per user');

  $p->exec('UPDATE wallets SET deposit_paise = 0, withdrawable_paise = 0 WHERE user_id = 2');
  $s->execute([2, 'TEST0002', 'Broke User', '9000000002', password_hash('local-test-only', PASSWORD_DEFAULT)]);
  ensure_wallet($p, 2);
  try { buy(2); throw new LogicException('Expected insufficient_balance'); } catch (RuntimeException $e) {
    check($e->getMessage() === 'insufficient_balance' && (int)$p->query('SELECT COUNT(*) FROM joining_bonuses WHERE user_id = 2')->fetchColumn() === 0, 'Failed investment awards zero bonus');
  }
}

echo "ALL $passed JOINING BONUS ASSERTIONS PASSED\n";

