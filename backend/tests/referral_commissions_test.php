<?php
declare(strict_types=1);
if (PHP_SAPI !== 'cli') { http_response_code(403); exit("CLI only\n"); }

// Disposable local MySQL/MariaDB only. Never use Hostinger production credentials.
$name = getenv('PB_TEST_DB_NAME') ?: 'powerbank_referral_test';
if (!str_ends_with($name, '_test') || !preg_match('/^[a-zA-Z0-9_]+$/', $name)) {
  throw new RuntimeException('Database name must end in _test');
}
function app_config(): array {
  global $name;
  return ['db' => [
    'host' => getenv('PB_TEST_DB_HOST') ?: '127.0.0.1',
    'port' => (int)(getenv('PB_TEST_DB_PORT') ?: 33307),
    'name' => $name,
    'user' => getenv('PB_TEST_DB_USER') ?: 'root',
    'pass' => getenv('PB_TEST_DB_PASSWORD') ?: '',
  ]];
}
require dirname(__DIR__) . '/api/v1/helpers/response.php';
require dirname(__DIR__) . '/api/v1/config/database.php';
require dirname(__DIR__) . '/api/v1/services/ledger.php';
if (($argv[1] ?? '') === '--claim') {
  try {
    claim_investment_day((int)($argv[2] ?? 0), (string)($argv[3] ?? ''));
  } catch (Throwable) {
    // Expected for losing concurrent contender after winning transaction sets 24h cooldown.
  }
  exit;
}

$passed = 0;
function check(bool $ok, string $label): void {
  global $passed;
  if (!$ok) throw new RuntimeException("FAIL: $label");
  $passed++;
}
check(daily_referral_commission(10000, 'B') === 800, 'Level B pays 8% of ₹100');
check(daily_referral_commission(10000, 'C') === 400, 'Level C pays 4% of ₹100');
check(daily_referral_commission(10000, 'D') === 200, 'Level D pays 2% of ₹100');
check(daily_referral_commission(7, 'B') === 1, 'Half-up paise rounding per day');
check(daily_referral_commission(0, 'D') === 0, 'Zero earnings produce no commission');

$p = db();
$tables = $p->query('SHOW TABLES')->fetchAll(PDO::FETCH_COLUMN);
if (!$tables) {
  foreach (['001_schema.sql', '005_money_mxpay.sql', '007_referral_commissions.sql'] as $file) {
    $sql = file_get_contents(dirname(__DIR__) . '/database/migrations/' . $file);
    if ($sql === false) throw new RuntimeException('Missing test migration');
    $p->exec($sql);
  }
}
if ((int)$p->query('SELECT COUNT(*) FROM users')->fetchColumn() !== 0 ||
    (int)$p->query('SELECT COUNT(*) FROM plans')->fetchColumn() !== 0) {
  throw new RuntimeException('Refusing to use a database with existing users or plans');
}

function balance(int $uid): int {
  $s = db()->prepare('SELECT withdrawable_paise FROM wallets WHERE user_id = ?');
  $s->execute([$uid]);
  return (int)$s->fetchColumn();
}
function investment(int $uid, string $ref, int $daily, int $elapsed, int $duration = 5): int {
  $s = db()->prepare("INSERT INTO investments (public_id, user_id, plan_id, amount_paise, daily_paise, duration_days, started_at) VALUES (?,?,1,10000,?,?,DATE_SUB(UTC_TIMESTAMP(), INTERVAL ? SECOND))");
  $s->execute([$ref, $uid, $daily, $duration, $elapsed]);
  return (int)db()->lastInsertId();
}
function commission_count(int $id): int {
  $s = db()->prepare('SELECT COUNT(*) FROM referral_commissions WHERE investment_id = ?');
  $s->execute([$id]);
  return (int)$s->fetchColumn();
}
function link_users(int $child, int $parent): void {
  db()->prepare('INSERT INTO referrals (referred_user_id, referrer_user_id, invitation_code_id) VALUES (?,?,1)')->execute([$child, $parent]);
}

try {
  $p->exec("INSERT INTO plans (id, name, display_price, display_daily, duration_days) VALUES (1,'Test',100,100,5)");
  $user = $p->prepare('INSERT INTO users (id, public_id, full_name, mobile, password_hash) VALUES (?,?,?,?,?)');
  for ($id = 1; $id <= 10; $id++) {
    $user->execute([$id, sprintf('TEST%04d', $id), "Test $id", sprintf('900000%04d', $id), password_hash('test-only-password', PASSWORD_DEFAULT)]);
    ensure_wallet($p, $id);
  }
  $p->exec("INSERT INTO invitation_codes (id, code) VALUES (1,'TESTONLY')");
  link_users(1, 2); link_users(2, 3); link_users(3, 4); link_users(4, 5);

  $inv = investment(1, 'TEST-DAILY', 10000, 86400 + 60);
  $r1 = claim_investment_day(1, 'TEST-DAILY');
  check($r1['claimedPaise'] === 10000 && balance(1) === 10000, 'Earning user retains full daily earnings on claim');
  check(balance(2) === 800, 'Direct inviter wallet receives ₹8');
  check(balance(3) === 400, 'Second inviter wallet receives ₹4');
  check(balance(4) === 200, 'Third inviter wallet receives ₹2');
  check(balance(5) === 0, 'Fourth inviter receives nothing');
  check(commission_count($inv) === 3, 'Three auditable daily commission records');
  $history = $p->query("SELECT user_id, amount_paise, note FROM wallet_transactions WHERE type='referral' ORDER BY user_id")->fetchAll();
  check(array_map(fn($r) => (int)$r['amount_paise'], $history) === [800, 400, 200], 'Wallet history reads back the three commission credits');
  check(array_map(fn($r) => referral_history_label($r['note']), $history) === ['Level B Income', 'Level C Income', 'Level D Income'], 'History labels match B/C/D levels');
  check((int)$p->query('SELECT total_earned_paise FROM wallets WHERE user_id=2')->fetchColumn() === 800, 'Wallet total earnings includes commission');
  $blockedRepeat = false;
  try { claim_investment_day(1, 'TEST-DAILY'); } catch (ApiError $e) { $blockedRepeat = $e->errCode === 'claim_cooldown'; }
  check($blockedRepeat && balance(2) === 800 && commission_count($inv) === 3, 'Repeat claim on same IST day cannot double-credit');

  $p->prepare('UPDATE investments SET last_credited_at = DATE_SUB(UTC_TIMESTAMP(), INTERVAL 172860 SECOND) WHERE id=?')->execute([$inv]);
  $r2 = claim_investment_day(1, 'TEST-DAILY');
  check($r2['claimedPaise'] === 10000 && balance(2) === 1600 && balance(3) === 800 && balance(4) === 400, 'Next click claims 1 day at each rate and locks until 24:00 IST');
  check(commission_count($inv) === 6, 'Day 2 adds one audit record per level');
  for ($step = 3; $step <= 5; $step++) {
    $p->prepare('UPDATE investments SET last_credited_at = DATE_SUB(UTC_TIMESTAMP(), INTERVAL 86460 SECOND) WHERE id=?')->execute([$inv]);
    claim_investment_day(1, 'TEST-DAILY');
  }
  check(balance(2) === 4000 && commission_count($inv) === 15, 'All 5 duration days stay claimable without expiry');
  $completedErr = false;
  try { claim_investment_day(1, 'TEST-DAILY'); } catch (ApiError $e) { $completedErr = $e->errCode === 'completed'; }
  check($completedErr, 'Completed investments stop paying');

  $roundInv = investment(1, 'TEST-ROUND', 7, 259260, 3);
  $rRound = claim_investment_day(1, 'TEST-ROUND');
  check($rRound['claimedPaise'] === 7 && balance(2) === 4001, 'Daily commission rounds half-up per claimed day');
  check(commission_count($roundInv) === 3, 'Sub-paise zero credits remain auditable');

  $solo = investment(6, 'TEST-SOLO', 10000, 86460);
  check(claim_investment_day(6, 'TEST-SOLO')['claimedPaise'] === 10000 && commission_count($solo) === 0, 'Missing inviter still permits user claim');
  link_users(7, 8); link_users(8, 7);
  $cycle = investment(7, 'TEST-CYCLE', 10000, 86460);
  check(claim_investment_day(7, 'TEST-CYCLE')['claimedPaise'] === 10000 && balance(8) === 800 && commission_count($cycle) === 1, 'Cycles stop before paying source or repeating an upline');
  link_users(9, 9);
  $self = investment(9, 'TEST-SELF', 10000, 86460);
  check(claim_investment_day(9, 'TEST-SELF')['claimedPaise'] === 10000 && commission_count($self) === 0, 'Self-referral cannot receive commission');

  $p->exec("UPDATE users SET deleted_at=UTC_TIMESTAMP() WHERE id=3");
  $deleted = investment(1, 'TEST-DELETED', 10000, 86460, 1);
  $before4 = balance(4);
  check(claim_investment_day(1, 'TEST-DELETED')['claimedPaise'] === 10000 && commission_count($deleted) === 2 && balance(4) === $before4 + 200, 'Deleted upline is skipped without promoting third upline');
  $p->exec('UPDATE users SET deleted_at=NULL WHERE id=3');

  $failure = investment(1, 'TEST-ROLLBACK', 10000, 86460, 1);
  $before1 = balance(1); $before2 = balance(2);
  $p->exec("CREATE TRIGGER test_commission_failure BEFORE INSERT ON wallet_transactions FOR EACH ROW BEGIN IF NEW.type='referral' THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Test rollback'; END IF; END");
  $failed = false;
  try { claim_investment_day(1, 'TEST-ROLLBACK'); } catch (PDOException $e) { $failed = true; }
  check($failed && balance(1) === $before1 && balance(2) === $before2 && commission_count($failure) === 0, 'Failure rolls back both earnings and commissions');
  $p->exec('DROP TRIGGER test_commission_failure');
  check(claim_investment_day(1, 'TEST-ROLLBACK')['claimedPaise'] === 10000 && commission_count($failure) === 3, 'Retry after rollback pays once');

  link_users(10, 2);
  $parallelInv = investment(10, 'TEST-CONCURRENT', 10000, 86460, 1);
  $before2 = balance(2);
  $processes = [];
  for ($i = 0; $i < 2; $i++) {
    $pipes = [];
    $process = proc_open([PHP_BINARY, __FILE__, '--claim', '10', 'TEST-CONCURRENT'], [0 => ['pipe', 'r'], 1 => ['pipe', 'w'], 2 => ['pipe', 'w']], $pipes);
    if (!is_resource($process)) throw new RuntimeException('Cannot launch concurrency test');
    fclose($pipes[0]);
    $processes[] = [$process, $pipes];
  }
  foreach ($processes as [$process, $pipes]) {
    stream_get_contents($pipes[1]); stream_get_contents($pipes[2]);
    fclose($pipes[1]); fclose($pipes[2]);
    check(proc_close($process) === 0, 'Concurrent claim request finishes cleanly');
  }
  check(balance(10) === 10000 && balance(2) === $before2 + 800 && commission_count($parallelInv) === 3, 'Concurrent requests pay daily earnings and commissions once');
  echo "ALL $passed REFERRAL COMMISSION ASSERTIONS PASSED\n";
} finally {
  $p->exec('DROP TRIGGER IF EXISTS test_commission_failure');
  foreach (['referral_commissions', 'wallet_transactions', 'wallets', 'investments', 'referrals', 'invitation_codes', 'users', 'plans'] as $table) {
    $p->exec("DELETE FROM $table");
  }
}