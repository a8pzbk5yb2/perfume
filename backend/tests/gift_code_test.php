<?php
declare(strict_types=1);
if (PHP_SAPI !== 'cli') exit;

$name = getenv('PB_TEST_DB_NAME') ?: 'powerbank_gift_code_test';
if (!preg_match('/^[a-zA-Z0-9_]+_test$/', $name)) {
  throw new RuntimeException('Use an isolated _test database');
}

function app_config(): array {
  global $name;
  return ['db' => ['host' => '127.0.0.1', 'port' => (int)(getenv('PB_TEST_DB_PORT') ?: 33307), 'name' => $name, 'user' => 'root', 'pass' => '']];
}

require dirname(__DIR__) . '/api/v1/config/database.php';
require dirname(__DIR__) . '/api/v1/services/ledger.php';

$passed = 0;
function check(bool $ok, string $rule): void {
  global $passed;
  if (!$ok) throw new RuntimeException($rule);
  $passed++;
}

function fail(int $status, string $code, string $message, array $fields = []): never {
  throw new RuntimeException($code);
}

// Pure validation and eligibility assertions (always verified without requiring MySQL)
check(normalize_gift_code('  fruit_50  ') === 'FRUIT_50', 'Normalizes gift code whitespace and case');
check(preg_match(GIFT_CODE_PATTERN, 'FRUIT50') === 1, 'Accepts valid uppercase alphanumeric code');
check(preg_match(GIFT_CODE_PATTERN, 'A') === 0, 'Rejects short code under 3 characters');

$now = strtotime('2026-12-02 12:00:00 UTC');
check(gift_code_redeemable(null, false, $now)['code'] === 'not_found', 'Missing gift code rejected');
check(gift_code_redeemable(['status' => 'paused', 'reward_paise' => 5000, 'uses' => 0, 'max_uses' => 10, 'expires_at' => null], false, $now)['code'] === 'inactive', 'Paused gift code rejected');
check(gift_code_redeemable(['status' => 'active', 'reward_paise' => 5000, 'uses' => 0, 'max_uses' => 10, 'expires_at' => '2026-12-02 11:59:59'], false, $now)['code'] === 'expired', 'Expired gift code rejected');
check(gift_code_redeemable(['status' => 'active', 'reward_paise' => 5000, 'uses' => 1, 'max_uses' => 10, 'expires_at' => '2026-12-02 13:00:00'], true, $now)['code'] === 'already_redeemed', 'Duplicate user redemption rejected');
check(gift_code_redeemable(['status' => 'active', 'reward_paise' => 5000, 'uses' => 10, 'max_uses' => 10, 'expires_at' => null], false, $now)['code'] === 'limit_reached', 'Exhausted gift code rejected');
check(gift_code_redeemable(['status' => 'active', 'reward_paise' => 0, 'uses' => 0, 'max_uses' => null, 'expires_at' => null], false, $now)['code'] === 'invalid_reward', 'Zero reward gift code rejected');
check(gift_code_redeemable(['status' => 'active', 'reward_paise' => 5000, 'uses' => 1, 'max_uses' => 10, 'expires_at' => '2026-12-02 13:00:00'], false, $now)['ok'] === true, 'Valid active gift code passes');

if (in_array('--with-db', $argv, true)) {
  $p = db();
  if ($p->query('SHOW TABLES')->fetchColumn()) throw new RuntimeException('Test database must be empty');
  foreach (['001_schema.sql', '005_money_mxpay.sql', '011_joining_bonus.sql', '012_gift_codes.sql'] as $file) {
    $p->exec((string)file_get_contents(dirname(__DIR__) . '/database/migrations/' . $file));
  }
  $u = $p->prepare('INSERT INTO users (id, public_id, full_name, mobile, password_hash) VALUES (?, ?, ?, ?, ?)');
  $u->execute([1, 'TEST0001', 'User One', '9000000001', password_hash('local-test-only', PASSWORD_DEFAULT)]);
  $u->execute([2, 'TEST0002', 'User Two', '9000000002', password_hash('local-test-only', PASSWORD_DEFAULT)]);
  ensure_wallet($p, 1);
  ensure_wallet($p, 2);

  $p->prepare("INSERT INTO gift_codes (public_id, code, title, reward_paise, max_uses, status) VALUES (?, ?, ?, ?, ?, 'active')")
    ->execute(['GC_test0001', 'FRUIT75', 'Harvest Gift', 7500, 1]);

  $res = tx(fn(PDO $txp) => redeem_gift_code($txp, 1, ' fruit75 '));
  check($res['reward'] === 75.0 && $res['wallet']['withdrawableBalance'] === 75.0, 'Redemption credits withdrawableBalance cleanly');
  check((int)$p->query("SELECT COUNT(*) FROM wallet_transactions WHERE user_id = 1 AND type = 'gift_code'")->fetchColumn() === 1, 'Ledger records gift_code transaction');

  try { tx(fn(PDO $txp) => redeem_gift_code($txp, 1, 'FRUIT75')); throw new LogicException('Expected already_redeemed'); } catch (RuntimeException $e) {
    check($e->getMessage() === 'already_redeemed', 'Blocks duplicate redemption by same user');
  }

  try { tx(fn(PDO $txp) => redeem_gift_code($txp, 2, 'FRUIT75')); throw new LogicException('Expected limit_reached'); } catch (RuntimeException $e) {
    check($e->getMessage() === 'limit_reached', 'Blocks redemption after max_uses exhausted');
  }
}

echo "ALL $passed GIFT CODE ASSERTIONS PASSED\n";

