<?php
declare(strict_types=1);
if (PHP_SAPI !== 'cli') exit;

$name = getenv('PB_TEST_DB_NAME') ?: 'powerbank_deposit_admin_fail_test';
if (!preg_match('/^[a-zA-Z0-9_]+_test$/', $name)) {
  throw new RuntimeException('Use an isolated _test database');
}

function app_config(): array {
  global $name;
  return ['db' => ['host' => '127.0.0.1', 'port' => (int)(getenv('PB_TEST_DB_PORT') ?: 33307), 'name' => $name, 'user' => 'root', 'pass' => '']];
}

require dirname(__DIR__) . '/api/v1/helpers/response.php';
require dirname(__DIR__) . '/api/v1/config/database.php';
require dirname(__DIR__) . '/api/v1/services/deposits.php';

$passed = 0;
function check(bool $ok, string $rule): void {
  global $passed;
  if (!$ok) throw new RuntimeException($rule);
  $passed++;
}

// Pure deposit fail transition guards & admin note decoding (always verified without requiring MySQL)
try {
  deposit_fail_guard(null);
  throw new LogicException('Expected 404 for missing deposit');
} catch (ApiError $e) {
  check($e->status === 404 && $e->errCode === 'not_found', 'Missing deposit fail guard throws 404');
}
foreach (['success', 'failed'] as $terminalStatus) {
  try {
    deposit_fail_guard(['order_id' => 'DEP_TERM', 'status' => $terminalStatus]);
    throw new LogicException("Expected 409 for $terminalStatus deposit");
  } catch (ApiError $e) {
    check($e->status === 409 && $e->errCode === 'invalid_state', "Rejects marking $terminalStatus deposit as failed");
  }
}
deposit_fail_guard(['order_id' => 'DEP_OK', 'status' => 'pending']);
$passed++;
check(deposit_decode_admin_note(null) === null, 'Null raw_callback yields null note');
check(deposit_decode_admin_note('{"status":true}') === null, 'Non-admin callback yields null note');
check(
  deposit_decode_admin_note('{"adminAction":"failed","reason":"  Unpaid UPI timeout  "}') === 'Unpaid UPI timeout',
  'Extracts trimmed admin failure reason from raw_callback'
);

if (in_array('--with-db', $argv, true)) {
  $p = db();
  if ($p->query('SHOW TABLES')->fetchColumn()) throw new RuntimeException('Test database must be empty');
  foreach (['001_schema.sql', '005_money_mxpay.sql'] as $file) {
    $p->exec((string)file_get_contents(dirname(__DIR__) . '/database/migrations/' . $file));
  }
  $p->prepare('INSERT INTO users (id, public_id, full_name, mobile, password_hash) VALUES (?, ?, ?, ?, ?)')
    ->execute([1, 'TEST0001', 'User One', '9000000001', password_hash('local-test-only', PASSWORD_DEFAULT)]);

  $p->prepare("INSERT INTO deposits (order_id, user_id, amount_paise, gateway, status, created_at) VALUES (?, ?, ?, 'mxpay', 'pending', UTC_TIMESTAMP())")
    ->execute(['DEP_DB_U1', 1, 50000]);

  $failedRow = tx(fn(PDO $txp) => deposit_mark_failed($txp, 'DEP_DB_U1', 'Payment not received', null));
  check(
    $failedRow['status'] === 'failed' && deposit_decode_admin_note($failedRow['raw_callback'] ?? null) === 'Payment not received',
    'Admin marks pending deposit failed and stores reason'
  );
  check(
    (int)$p->query("SELECT COUNT(*) FROM notifications WHERE user_id = 1 AND title = 'Deposit DEP_DB_U1'")->fetchColumn() === 1,
    'User notification recorded when admin marks deposit failed'
  );
}

echo "ALL $passed DEPOSIT ADMIN FAIL ASSERTIONS PASSED\n";
