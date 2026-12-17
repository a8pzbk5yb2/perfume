<?php
declare(strict_types=1);
if (PHP_SAPI !== 'cli') exit;

require dirname(__DIR__) . '/api/v1/services/ledger.php';

$passed = 0;
function check(bool $ok, string $rule): void {
  global $passed;
  if (!$ok) throw new RuntimeException($rule);
  $passed++;
}

// 1. IST midnight rollover around 18:29:59Z / 18:30:00Z
$beforeMidnightIst = new DateTimeImmutable('2026-12-06 18:29:59', new DateTimeZone('UTC'));
$atMidnightIst = new DateTimeImmutable('2026-12-06 18:30:00', new DateTimeZone('UTC'));
check(plan_referral_ist_date($beforeMidnightIst) === '2026-12-06', '23:59:59 IST stays on 2026-12-06');
check(plan_referral_ist_date($atMidnightIst) === '2026-12-07', '00:00:00 IST advances to 2026-12-07');

// 2. Cycle transitions: 1 -> 2 -> 3 -> reset (1, 2, 3...)
$slot0 = plan_referral_next_slot(0);
$slot1 = plan_referral_next_slot(1);
$slot2 = plan_referral_next_slot(2);
$slot3 = plan_referral_next_slot(3);
$slot5 = plan_referral_next_slot(5);
check($slot0 === ['cycleNumber' => 1, 'positionInCycle' => 1, 'completedCyclesAfter' => 0], '0 eligible -> Cycle 1 Pos 1');
check($slot1 === ['cycleNumber' => 1, 'positionInCycle' => 2, 'completedCyclesAfter' => 0], '1 eligible -> Cycle 1 Pos 2');
check($slot2 === ['cycleNumber' => 1, 'positionInCycle' => 3, 'completedCyclesAfter' => 1], '2 eligible -> Cycle 1 Pos 3 + completes cycle 1');
check($slot3 === ['cycleNumber' => 2, 'positionInCycle' => 1, 'completedCyclesAfter' => 1], '3 eligible -> resets to Cycle 2 Pos 1');
check($slot5 === ['cycleNumber' => 2, 'positionInCycle' => 3, 'completedCyclesAfter' => 2], '5 eligible -> Cycle 2 Pos 3 + completes cycle 2');

// 3. Tier extraction per position
$cfg = ['enabled' => 1, 'reward_1_paise' => 5000, 'reward_2_paise' => 7500, 'reward_3_paise' => 10000];
check(plan_referral_tier_paise($cfg, 1) === 5000, 'Position 1 maps to reward_1_paise');
check(plan_referral_tier_paise($cfg, 2) === 7500, 'Position 2 maps to reward_2_paise');
check(plan_referral_tier_paise($cfg, 3) === 10000, 'Position 3 maps to reward_3_paise');
check(plan_referral_tier_paise($cfg, 4) === 0, 'Out-of-range position returns 0');

// 4. Eligibility conditions (all 8 backend constraints)
check(plan_referral_eligible_for_purchase(10, 20, 1, 'active', 10000, false, true, 5000), 'First active positive investment qualifies');
check(!plan_referral_eligible_for_purchase(0, 20, 1, 'active', 10000, false, true, 5000), 'Missing referrer never qualifies');
check(!plan_referral_eligible_for_purchase(20, 20, 1, 'active', 10000, false, true, 5000), 'Self-referral never qualifies');
check(!plan_referral_eligible_for_purchase(10, 20, 2, 'active', 10000, false, true, 5000), 'Second investment never qualifies');
check(!plan_referral_eligible_for_purchase(10, 20, 1, 'pending', 10000, false, true, 5000), 'Pending investment never qualifies');
check(!plan_referral_eligible_for_purchase(10, 20, 1, 'failed', 10000, false, true, 5000), 'Failed investment never qualifies');
check(!plan_referral_eligible_for_purchase(10, 20, 1, 'cancelled', 10000, false, true, 5000), 'Cancelled investment never qualifies');
check(!plan_referral_eligible_for_purchase(10, 20, 1, 'active', 0, false, true, 5000), 'Zero-amount investment never qualifies');
check(!plan_referral_eligible_for_purchase(10, 20, 1, 'active', 10000, true, true, 5000), 'Already awarded invited user never qualifies');
check(!plan_referral_eligible_for_purchase(10, 20, 1, 'active', 10000, false, false, 5000), 'Disabled plan never qualifies');
check(!plan_referral_eligible_for_purchase(10, 20, 1, 'active', 10000, false, true, 0), 'Zero-paise tier never qualifies');

// 5. Validation rules
$validEnabled = plan_referral_validate_input(['enabled' => true, 'reward1' => 50, 'reward2' => 75, 'reward3' => 100]);
check($validEnabled['errors'] === [] && $validEnabled['reward1Paise'] === 5000, 'Enabled plan with positive rewards passes validation');
$invalidZeroTier = plan_referral_validate_input(['enabled' => true, 'reward1' => 50, 'reward2' => 0, 'reward3' => 100]);
check(isset($invalidZeroTier['errors']['reward2']), 'Enabled plan with 0 reward fails field reward2');
$validDisabled = plan_referral_validate_input(['enabled' => false, 'reward1' => 0, 'reward2' => 75, 'reward3' => 0]);
check($validDisabled['errors'] === [] && $validDisabled['enabled'] === false, 'Disabled plan allows 0 rewards');

// 6. Task 3 plan_out / plan_referral_out_from_row / route contract checks
require_once dirname(__DIR__) . '/api/v1/controllers/UserController.php';
$rowMissingPrr = [
  'id' => 99, 'name' => 'No Join Plan', 'icon' => 'zap', 'image_url' => null,
  'display_price' => 100, 'display_daily' => 10, 'duration_days' => 5,
  'description' => 'Fallback test', 'status' => 'active', 'sort_order' => 1,
];
check(
  plan_referral_out_from_row($rowMissingPrr) === ['enabled' => false, 'reward1' => 0, 'reward2' => 0, 'reward3' => 0],
  'plan_referral_out_from_row defaults disabled 0/0/0 when prr_* columns are absent'
);
check(
  plan_out($rowMissingPrr)['referralRewards'] === ['enabled' => false, 'reward1' => 0, 'reward2' => 0, 'reward3' => 0],
  'plan_out defaults referralRewards cleanly when prr_* columns are absent'
);
$rowNullPrr = $rowMissingPrr + [
  'prr_enabled' => null, 'prr_reward_1_paise' => null, 'prr_reward_2_paise' => null, 'prr_reward_3_paise' => null,
];
check(
  plan_out($rowNullPrr)['referralRewards'] === ['enabled' => false, 'reward1' => 0, 'reward2' => 0, 'reward3' => 0],
  'plan_out defaults referralRewards cleanly when prr_* columns are null'
);
$rowWithPrr = $rowMissingPrr + [
  'prr_enabled' => 1, 'prr_reward_1_paise' => 5000, 'prr_reward_2_paise' => 7500, 'prr_reward_3_paise' => 10000,
];
check(
  plan_referral_out_from_row($rowWithPrr) === ['enabled' => true, 'reward1' => 50, 'reward2' => 75, 'reward3' => 100],
  'plan_referral_out_from_row extracts enabled and INR tier amounts'
);
check(
  plan_out($rowWithPrr)['referralRewards'] === ['enabled' => true, 'reward1' => 50, 'reward2' => 75, 'reward3' => 100],
  'plan_out exposes joined referralRewards shape'
);
$adminRoutes = require dirname(__DIR__) . '/api/v1/controllers/admin.routes.php';
check(isset($adminRoutes['PUT /admin/plan-referrals/{id}']), 'admin.routes.php registers PUT /admin/plan-referrals/{id}');

// 7. Guard against double-inclusion via index.php glob() after ledger.php require_once
require dirname(__DIR__) . '/api/v1/services/plan-referral-rewards.php';
check(defined('PLAN_REFERRAL_MAX_INR') && PLAN_REFERRAL_MAX_INR === 1000000, 'Direct repeat require preserves PLAN_REFERRAL_MAX_INR without fatal redeclare');

// 8. Boot api/v1/index.php end-to-end (loads config, helpers, middleware, services/*, controllers/*)
$tmpCfg = tempnam(sys_get_temp_dir(), 'pbcfg');
file_put_contents($tmpCfg, "<?php return ['allowed_origins' => [], 'cookie_domain' => ''];\n");
try {
  $indexFile = dirname(__DIR__) . '/api/v1/index.php';
  $bootCode = sprintf(
    "<?php\n\$_SERVER['REQUEST_METHOD'] = 'GET';\n\$_SERVER['REQUEST_URI'] = '/api/v1/auth/csrf';\nputenv(%s);\nrequire %s;\n",
    var_export('PB_CONFIG=' . $tmpCfg, true),
    var_export($indexFile, true)
  );
  $proc = proc_open([PHP_BINARY], [['pipe', 'r'], ['pipe', 'w'], ['pipe', 'w']], $pipes);
  check(is_resource($proc), 'Subprocess started for index.php boot test');
  fwrite($pipes[0], $bootCode);
  fclose($pipes[0]);
  $stdout = stream_get_contents($pipes[1]);
  $stderr = stream_get_contents($pipes[2]);
  fclose($pipes[1]);
  fclose($pipes[2]);
  $code = proc_close($proc);
  $decoded = json_decode((string)$stdout, true);
  check($code === 0 && is_array($decoded) && ($decoded['success'] ?? false) === true && !empty($decoded['data']['csrfToken']), 'API entrypoint index.php boots without service redeclare error: ' . $stdout . ' ' . $stderr);
} finally {
  @unlink($tmpCfg);
}

// Stub API controller globals only when running DB integration checks
if (in_array('--with-db', $argv, true)) {
  $name = getenv('PB_TEST_DB_NAME') ?: 'powerbank_plan_ref_test';
  if (!preg_match('/^[a-zA-Z0-9_]+_test$/', $name)) {
    throw new RuntimeException('Use an isolated _test database');
  }
  function app_config(): array {
    global $name;
    return ['db' => ['host' => '127.0.0.1', 'port' => (int)(getenv('PB_TEST_DB_PORT') ?: 33307), 'name' => $name, 'user' => 'root', 'pass' => '']];
  }
  require dirname(__DIR__) . '/api/v1/config/database.php';
  require dirname(__DIR__) . '/api/v1/helpers/validator.php';
  require dirname(__DIR__) . '/api/v1/controllers/MoneyController.php';
  require dirname(__DIR__) . '/api/v1/controllers/AdminContentController.php';

  final class PlanRefTestResult extends RuntimeException {
    public function __construct(public array $data, public int $status = 200) { parent::__construct('response'); }
  }
  final class PlanRefTestError extends RuntimeException {
    public function __construct(public int $status, string $code, public string $errMessage, public array $fields = []) {
      parent::__construct($code);
    }
  }
  function ok(array $data, int $status = 200): never { throw new PlanRefTestResult($data, $status); }
  function fail(int $status, string $code, string $message, array $fields = []): never { throw new PlanRefTestError($status, $code, $message, $fields); }
  function require_user(): array { return $GLOBALS['test_user_row'] ?? ['id' => $GLOBALS['test_buyer']]; }
  function require_admin(string $minRole = 'viewer'): array { return $GLOBALS['test_admin_row'] ?? ['id' => 1, 'username' => 'admin1', 'full_name' => 'Admin One', 'role' => 'admin']; }
  function admin_log(array $admin, string $action, ?string $type = null, $id = null, array $details = []): void {
    $GLOBALS['test_admin_logs'][] = compact('action', 'type', 'id', 'details');
  }
  function like_esc(string $q): string { return '%' . str_replace(['\\', '%', '_'], ['\\\\', '\\%', '\\_'], $q) . '%'; }
  function user_out(array $u): array {
    return ['id' => (string)($u['public_id'] ?? ''), 'name' => (string)($u['full_name'] ?? ''), 'mobile' => (string)($u['mobile'] ?? '')];
  }
  function body(): array { return $GLOBALS['test_body'] ?? ['planId' => $GLOBALS['test_plan_id']]; }
  function iso_utc(?string $value): ?string { return $value === null ? null : $value . 'Z'; }
  function call_controller(callable $fn, ?array $body = null): array {
    $prevBody = $GLOBALS['test_body'] ?? null;
    $GLOBALS['test_body'] = $body;
    try {
      $fn();
      throw new LogicException('Expected ok() response');
    } catch (PlanRefTestResult $r) {
      return ['status' => $r->status, 'data' => $r->data];
    } finally {
      $GLOBALS['test_body'] = $prevBody;
    }
  }
  function expect_api_error(callable $fn, int $status, string $code, array $fieldKeys = [], ?array $body = null): PlanRefTestError {
    $prevBody = $GLOBALS['test_body'] ?? null;
    $GLOBALS['test_body'] = $body;
    try {
      $fn();
      throw new LogicException("Expected $status $code error");
    } catch (PlanRefTestError $e) {
      check($e->status === $status && $e->getMessage() === $code, "Expected $status/$code, got {$e->status}/{$e->getMessage()}");
      foreach ($fieldKeys as $k) {
        check(isset($e->fields[$k]), "Expected validation field '$k' in error fields");
      }
      return $e;
    } finally {
      $GLOBALS['test_body'] = $prevBody;
    }
  }
  function buy_plan(int $uid, int $planId): array {
    $GLOBALS['test_buyer'] = $uid;
    $GLOBALS['test_plan_id'] = $planId;
    unset($GLOBALS['test_user_row'], $GLOBALS['test_body']);
    try { money_investment_create(); } catch (PlanRefTestResult $r) { return $r->data; }
  }

  $p = db();
  if ($p->query('SHOW TABLES')->fetchColumn()) throw new RuntimeException('Test database must be empty');
  foreach (['001_schema.sql', '005_money_mxpay.sql', '007_referral_commissions.sql', '009_plan_image.sql', '011_joining_bonus.sql', '012_gift_codes.sql', '015_plan_referral_rewards.sql'] as $file) {
    $p->exec((string)file_get_contents(dirname(__DIR__) . '/database/migrations/' . $file));
  }

  $hash = password_hash('local-test-only', PASSWORD_DEFAULT);
  $p->prepare("INSERT INTO admin_users (id, username, full_name, password_hash, role, status) VALUES (1, 'admin1', 'Admin One', ?, 'admin', 'active')")->execute([$hash]);

  $p->exec("INSERT INTO plans (id, name, display_price, display_daily, duration_days, status, sort_order) VALUES
    (1, 'Basic Plan', 100, 10, 5, 'active', 1),
    (2, 'Silver Plan', 500, 60, 5, 'active', 2),
    (3, 'Paused Plan', 200, 20, 5, 'active', 3)");
  $p->exec("INSERT INTO plan_referral_rewards (plan_id, enabled, reward_1_paise, reward_2_paise, reward_3_paise) VALUES
    (1, 1, 5000, 7500, 10000),
    (2, 1, 10000, 15000, 20000),
    (3, 0, 5000, 7500, 10000)
    ON DUPLICATE KEY UPDATE enabled = VALUES(enabled), reward_1_paise = VALUES(reward_1_paise), reward_2_paise = VALUES(reward_2_paise), reward_3_paise = VALUES(reward_3_paise)");

  $us = $p->prepare('INSERT INTO users (id, public_id, full_name, mobile, password_hash) VALUES (?, ?, ?, ?, ?)');
  $us->execute([1, 'REF0001', 'Referrer One', '9000000001', $hash]);
  $p->exec("INSERT INTO invitation_codes (id, code, owner_user_id) VALUES (1, 'REF1CODE', 1)");
  $rs = $p->prepare('INSERT INTO referrals (referrer_user_id, referred_user_id, invitation_code_id) VALUES (1, ?, 1)');

  for ($id = 2; $id <= 8; $id++) {
    $us->execute([$id, "BUY000$id", "Buyer $id", '900000000' . $id, $hash]);
    $rs->execute([$id]);
    ensure_wallet($p, $id);
    $p->prepare('UPDATE wallets SET deposit_paise = 200000 WHERE user_id = ?')->execute([$id]);
  }
  // Buyer 9 has 0 balance (failed purchase test)
  $us->execute([9, 'BUY0009', 'Broke Buyer', '9000000009', $hash]);
  $rs->execute([9]);
  ensure_wallet($p, 9);

  // Buyers 2,3,4,5 buy Basic Plan (1): 50 + 75 + 100 + 50 (cycle reset!) = ₹275
  $r2 = buy_plan(2, 1);
  check(($r2['planReferralAwarded'] ?? false) === true, 'First buyer plan purchase returns planReferralAwarded = true');
  buy_plan(3, 1);
  buy_plan(4, 1);
  buy_plan(5, 1);

  // Buyer 2 buys Basic Plan a SECOND time -> must NOT award duplicate reward
  $r2Repeat = buy_plan(2, 1);
  check(($r2Repeat['planReferralAwarded'] ?? true) === false, 'Second purchase by buyer 2 returns planReferralAwarded = false');

  // Buyer 6 buys Silver Plan (2) same day -> independent cycle starts at 1st = ₹100
  $r6 = buy_plan(6, 2);
  check(($r6['planReferralAwarded'] ?? false) === true, 'Buyer 6 first purchase on Silver Plan returns planReferralAwarded = true');

  // Buyer 7 buys Paused Plan (3, enabled = 0) -> zero reward, then buys Basic Plan (no longer 1st investment!) -> zero reward
  $r7Disabled = buy_plan(7, 3);
  check(($r7Disabled['planReferralAwarded'] ?? true) === false, 'Disabled plan returns planReferralAwarded = false');
  $r7Second = buy_plan(7, 1);
  check(($r7Second['planReferralAwarded'] ?? true) === false, 'Buyer 7 subsequent Basic Plan purchase returns planReferralAwarded = false');

  // Buyer 9 fails insufficient balance -> zero reward
  try { buy_plan(9, 1); throw new LogicException('Expected insufficient_balance'); } catch (RuntimeException $e) {
    check($e->getMessage() === 'insufficient_balance', 'Insufficient balance purchase rejects cleanly');
  }

  // Referrer wallet must have ₹275 + ₹100 = ₹375 (37500 paise) withdrawable + earned
  $rw = $p->query('SELECT withdrawable_paise, total_earned_paise FROM wallets WHERE user_id = 1')->fetch();
  check((int)$rw['withdrawable_paise'] === 37500 && (int)$rw['total_earned_paise'] === 37500, 'Referrer wallet receives exact ₹375 across Basic cycle + Silver 1st');
  check((int)$p->query("SELECT COUNT(*) FROM wallet_transactions WHERE user_id = 1 AND type = 'referral' AND status = 'success'")->fetchColumn() === 5, 'Exactly 5 referral transactions recorded');
  check((int)$p->query('SELECT eligible_count FROM plan_referral_progress WHERE referrer_user_id = 1 AND plan_id = 1')->fetchColumn() === 4, 'Basic plan has 4 eligible referrals');
  check((int)$p->query('SELECT completed_cycles FROM plan_referral_progress WHERE referrer_user_id = 1 AND plan_id = 1')->fetchColumn() === 1, 'Basic plan has 1 completed cycle');
  check((int)$p->query('SELECT eligible_count FROM plan_referral_progress WHERE referrer_user_id = 1 AND plan_id = 2')->fetchColumn() === 1, 'Silver plan has independent 1 eligible referral');
  check((int)$p->query('SELECT COUNT(*) FROM plan_referral_progress WHERE referrer_user_id = 1 AND plan_id = 3')->fetchColumn() === 0, 'Disabled plan never creates cycle progress');
  check((int)$p->query('SELECT reward_paise FROM referrals WHERE referred_user_id = 2')->fetchColumn() === 5000, 'Buyer 2 synced reward_paise = 5000');
  check($p->query('SELECT reward_credited_at FROM referrals WHERE referred_user_id = 2')->fetchColumn() !== null, 'Buyer 2 synced reward_credited_at');
  check((int)$p->query('SELECT reward_paise FROM referrals WHERE referred_user_id = 7')->fetchColumn() === 0, 'Buyer 7 disabled-then-second purchase synced reward_paise = 0');
  check($p->query('SELECT reward_credited_at FROM referrals WHERE referred_user_id = 7')->fetchColumn() === null, 'Buyer 7 reward_credited_at remains null');

  $txNote = (string)$p->query("SELECT note FROM wallet_transactions WHERE user_id = 1 AND type = 'referral' ORDER BY id ASC LIMIT 1")->fetchColumn();
  check($txNote === 'Plan referral reward (Basic Plan • 1/3) from BUY0002', 'Ledger note uses UTF-8 bullet and buyer public ID');

  // Verify read-only admin & user dashboard aggregations match DB ledger
  $adminDash = plan_referral_admin_dashboard($p);
  check((int)$adminDash['summary']['enabledPlansCount'] === 2, 'Admin dashboard shows 2 enabled plans');
  check((int)$adminDash['summary']['todayEligibleReferrals'] === 5, 'Admin dashboard shows 5 today eligible referrals');
  check((int)$adminDash['summary']['todayCompletedCycles'] === 1, 'Admin dashboard shows 1 today completed cycle');
  check((float)$adminDash['summary']['todayRewardEarnings'] === 375.0, 'Admin dashboard shows ₹375 today reward payouts');
  check(count($adminDash['recentAwards']) === 5, 'Admin dashboard returns 5 recent awards');

  $userDash = plan_referral_user_dashboard($p, 1);
  check((int)$userDash['summary']['todayEligibleReferrals'] === 5, 'User dashboard shows 5 today eligible referrals');
  check((int)$userDash['summary']['todayCompletedCycles'] === 1, 'User dashboard shows 1 completed cycle');
  check((float)$userDash['summary']['totalEarnings'] === 375.0, 'User dashboard shows ₹375 total earnings');
  $basicUserRow = array_values(array_filter($userDash['planReferrals'], fn($x) => $x['planId'] === '1'))[0] ?? null;
  check($basicUserRow !== null && $basicUserRow['currentCycleCount'] === 1 && $basicUserRow['nextPosition'] === 2 && $basicUserRow['nextReward'] === 75, 'User Basic Plan shows 1/3 progress and next 2nd = ₹75');

  // Verify duplicate protection via direct second call on already-awarded investment ID (both real and unknown IDs)
  $samePlan = $p->query('SELECT * FROM plans WHERE id = 1')->fetch();
  $dupReal = tx(fn(PDO $pdo) => award_plan_referral_reward($pdo, 6, $samePlan, (string)$r6['investment']['id'], 50000, 1));
  check($dupReal['credited'] === false, 'Duplicate award attempt on already-awarded buyer with real investment ID is ignored');
  $dup = tx(fn(PDO $pdo) => award_plan_referral_reward($pdo, 6, $samePlan, 'DUP_INV_1', 50000, 1));
  check($dup['credited'] === false, 'Duplicate award attempt on unknown investment ID is ignored');

  // Verify ascending lock order when buyer ID < referrer ID (buyer 10 < referrer 11)
  $us->execute([10, 'BUY0010', 'Buyer 10', '9000000010', $hash]);
  $us->execute([11, 'REF0011', 'Referrer 11', '9000000011', $hash]);
  $p->exec("INSERT INTO invitation_codes (id, code, owner_user_id) VALUES (2, 'REF11CODE', 11)");
  $p->exec('INSERT INTO referrals (referrer_user_id, referred_user_id, invitation_code_id) VALUES (11, 10, 2)');
  ensure_wallet($p, 10);
  $p->prepare('UPDATE wallets SET deposit_paise = 200000 WHERE user_id = 10')->execute();
  $r10 = buy_plan(10, 1);
  check(($r10['planReferralAwarded'] ?? false) === true, 'Purchase with buyerId < referrerId awards referral cleanly');
  check((int)$p->query('SELECT withdrawable_paise FROM wallets WHERE user_id = 11')->fetchColumn() === 5000, 'Referrer 11 wallet credited ₹50');

  // Verify IST midnight rollover resets daily cycle cleanly (2025-01-10 18:29:59Z -> 18:30:00Z)
  $us->execute([12, 'BUY0012', 'Buyer 12', '9000000012', $hash]);
  $us->execute([13, 'BUY0013', 'Buyer 13', '9000000013', $hash]);
  $p->exec('INSERT INTO referrals (referrer_user_id, referred_user_id, invitation_code_id) VALUES (11, 12, 2), (11, 13, 2)');
  $p->exec("INSERT INTO investments (public_id, user_id, plan_id, amount_paise, daily_paise, duration_days, days_credited, status) VALUES
    ('INVMID01', 12, 1, 10000, 1000, 5, 0, 'active'),
    ('INVMID02', 13, 1, 10000, 1000, 5, 0, 'active')");
  $beforeMidnightAward = tx(fn(PDO $pdo) => award_plan_referral_reward(
    $pdo, 12, $samePlan, 'INVMID01', 10000, 11, new DateTimeImmutable('2025-01-10 18:29:59', new DateTimeZone('UTC'))
  ));
  $afterMidnightAward = tx(fn(PDO $pdo) => award_plan_referral_reward(
    $pdo, 13, $samePlan, 'INVMID02', 10000, 11, new DateTimeImmutable('2025-01-10 18:30:00', new DateTimeZone('UTC'))
  ));
  check(($beforeMidnightAward['position'] ?? 0) === 1 && ($afterMidnightAward['position'] ?? 0) === 1, 'IST midnight rollover starts fresh cycle position 1 on new IST day');
  check((int)$p->query("SELECT COUNT(*) FROM plan_referral_progress WHERE referrer_user_id = 11 AND plan_id = 1 AND reward_date IN ('2025-01-10', '2025-01-11')")->fetchColumn() === 2, 'Two separate IST date progress rows created across midnight');

  // Verify deleted referrer & unreferred buyer return null referrer and zero plan referral reward
  $us->execute([14, 'REF0014', 'Deleted Referrer', '9000000014', $hash]);
  $p->exec('UPDATE users SET deleted_at = UTC_TIMESTAMP() WHERE id = 14');
  $p->exec("INSERT INTO invitation_codes (id, code, owner_user_id) VALUES (3, 'REF14CODE', 14)");
  $us->execute([15, 'BUY0015', 'Buyer 15', '9000000015', $hash]);
  $p->exec('INSERT INTO referrals (referrer_user_id, referred_user_id, invitation_code_id) VALUES (14, 15, 3)');
  ensure_wallet($p, 15);
  $p->prepare('UPDATE wallets SET deposit_paise = 200000 WHERE user_id = 15')->execute();
  check(plan_referral_referrer_for_buyer($p, 15) === null, 'Soft-deleted referrer resolves to null');
  $r15 = buy_plan(15, 1);
  check(($r15['planReferralAwarded'] ?? true) === false, 'Buyer with soft-deleted referrer receives no plan referral award');

  $us->execute([16, 'BUY0016', 'Unreferred Buyer', '9000000016', $hash]);
  ensure_wallet($p, 16);
  $p->prepare('UPDATE wallets SET deposit_paise = 200000 WHERE user_id = 16')->execute();
  check(plan_referral_referrer_for_buyer($p, 16) === null, 'Unreferred buyer resolves to null');
  $r16 = buy_plan(16, 1);
  check(($r16['planReferralAwarded'] ?? true) === false && ($r16['joiningBonus']['credited'] ?? false) === true, 'Unreferred buyer skips plan referral and still earns joining bonus');

  // Zero-amount investment never earns reward
  $us->execute([17, 'BUY0017', 'Zero Inv Buyer', '9000000017', $hash]);
  $p->exec('INSERT INTO referrals (referrer_user_id, referred_user_id, invitation_code_id) VALUES (1, 17, 1)');
  $p->exec("INSERT INTO investments (public_id, user_id, plan_id, amount_paise, daily_paise, duration_days, days_credited, status) VALUES ('INVZERO1', 17, 1, 0, 0, 5, 0, 'active')");
  $zeroAward = tx(fn(PDO $pdo) => award_plan_referral_reward($pdo, 17, $samePlan, 'INVZERO1', 0, 1));
  check($zeroAward['credited'] === false, 'Zero-amount investment never credits referral reward');

  // Verify concurrent first-time buyers on distinct referrers/plans do not gap-lock each other on uq_plan_ref_award_referred
  $us->execute([18, 'BUY0018', 'Buyer 18', '9000000018', $hash]);
  $us->execute([19, 'BUY0019', 'Buyer 19', '9000000019', $hash]);
  $p->exec('INSERT INTO referrals (referrer_user_id, referred_user_id, invitation_code_id) VALUES (1, 18, 1), (11, 19, 2)');
  $silverPlan = $p->query('SELECT * FROM plans WHERE id = 2')->fetch();
  $d = app_config()['db'];
  $p2 = new PDO("mysql:host={$d['host']};port={$d['port']};dbname={$d['name']};charset=utf8mb4", $d['user'], $d['pass'], [
    PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC, PDO::ATTR_EMULATE_PREPARES => false,
  ]);
  $p2->exec("SET time_zone = '+00:00'");
  $p2->exec('SET SESSION innodb_lock_wait_timeout = 2');

  $p->beginTransaction();
  $p->exec("INSERT INTO investments (public_id, user_id, plan_id, amount_paise, daily_paise, duration_days, days_credited, status) VALUES ('INVCONC18', 18, 1, 10000, 1000, 5, 0, 'active')");
  $c18 = award_plan_referral_reward($p, 18, $samePlan, 'INVCONC18', 10000, 1);

  $p2->beginTransaction();
  $p2->exec("INSERT INTO investments (public_id, user_id, plan_id, amount_paise, daily_paise, duration_days, days_credited, status) VALUES ('INVCONC19', 19, 2, 50000, 6000, 5, 0, 'active')");
  $c19 = award_plan_referral_reward($p2, 19, $silverPlan, 'INVCONC19', 50000, 11);
  $p2->commit();
  $p->commit();
  check(($c18['credited'] ?? false) === true && ($c19['credited'] ?? false) === true, 'Concurrent first-time referred buyers on distinct plans/referrers succeed without gap-lock wait or deadlock');

  // Verify post-concurrent dashboard aggregations, historical vs today split, and read-only endpoints
  $awardsBeforeReads = (int)$p->query('SELECT COUNT(*) FROM plan_referral_awards')->fetchColumn();
  $w1BeforeReads = (int)$p->query('SELECT withdrawable_paise FROM wallets WHERE user_id = 1')->fetchColumn();

  $adminDashNow = plan_referral_admin_dashboard($p);
  check((int)$adminDashNow['summary']['todayEligibleReferrals'] === 8 && (float)$adminDashNow['summary']['todayRewardEarnings'] === 600.0, 'Admin dashboard separates today eligible (8) and payouts (₹600)');
  check((int)$adminDashNow['summary']['totalEligibleReferrals'] === 10 && (float)$adminDashNow['summary']['totalRewardEarnings'] === 700.0, 'Admin dashboard totals include historical awards (10 / ₹700)');
  check(count($adminDashNow['recentAwards']) === 10, 'Admin dashboard lists all 10 recent awards');

  $user11Dash = plan_referral_user_dashboard($p, 11);
  check((int)$user11Dash['summary']['todayEligibleReferrals'] === 2 && (float)$user11Dash['summary']['todayEarnings'] === 150.0, 'User 11 today earnings reflect today awards only (₹150)');
  check((int)$user11Dash['summary']['totalEligibleReferrals'] === 4 && (float)$user11Dash['summary']['totalEarnings'] === 250.0, 'User 11 total earnings include historical awards (₹250)');
  check(count($user11Dash['planReferrals']) === 2, 'User 11 sees only active enabled plans (Paused Plan 3 hidden when 0 earnings)');
  $user11HistDash = plan_referral_user_dashboard($p, 11, new DateTimeImmutable('2025-01-10 18:29:59', new DateTimeZone('UTC')));
  check((int)$user11HistDash['summary']['todayEligibleReferrals'] === 1 && (float)$user11HistDash['summary']['todayEarnings'] === 50.0 && (float)$user11HistDash['summary']['totalEarnings'] === 250.0, 'User dashboard filters todayDate in IST while keeping all-time totals');

  $user1RowAfter = array_values(array_filter(plan_referral_user_dashboard($p, 1)['planReferrals'], fn($x) => $x['planId'] === '1'))[0] ?? null;
  check($user1RowAfter !== null && $user1RowAfter['currentCycleCount'] === 2 && $user1RowAfter['nextPosition'] === 3 && $user1RowAfter['nextReward'] === 100, 'User 1 Basic Plan advances to 2/3 and next 3rd = ₹100');

  // Read endpoints: GET /plans, GET /me/dashboard, GET /me/referrals, GET /admin/plans, GET /admin/referrals
  $pubPlans = call_controller(fn() => user_plans())['data']['plans'];
  check(count($pubPlans) === 3 && ($pubPlans[0]['referralRewards']['reward1'] ?? 0) === 50 && ($pubPlans[2]['referralRewards']['enabled'] ?? true) === false, 'user_plans exposes joined referralRewards');

  $GLOBALS['test_user_row'] = $p->query('SELECT * FROM users WHERE id = 1')->fetch();
  $u1Dash = call_controller(fn() => user_dashboard())['data'];
  check(count($u1Dash['plans']) === 3 && ($u1Dash['plans'][1]['referralRewards']['reward3'] ?? 0) === 200, 'user_dashboard exposes plans with joined referralRewards');

  $u1Refs = call_controller(fn() => user_referrals())['data'];
  check(($u1Refs['planReferralSummary']['totalEarnings'] ?? 0) === 450.0 && count($u1Refs['planReferrals']) === 2, 'user_referrals includes planReferralSummary and planReferrals');

  $admPlans = call_controller(fn() => admin_plans_list())['data']['plans'];
  check(count($admPlans) === 3 && ($admPlans[0]['referralRewards']['enabled'] ?? false) === true, 'admin_plans_list exposes joined referralRewards');
  $prevGet = $_GET;
  $_GET = ['q' => 'Silver', 'status' => 'active'];
  $admPlansFiltered = call_controller(fn() => admin_plans_list())['data']['plans'];
  check(count($admPlansFiltered) === 1 && $admPlansFiltered[0]['name'] === 'Silver Plan' && ($admPlansFiltered[0]['referralRewards']['reward1'] ?? 0) === 100, 'admin_plans_list supports q and status filters with joined referralRewards');

  $_GET = [];
  $admRefs = call_controller(fn() => admin_referrals())['data'];
  $buy2Row = array_values(array_filter($admRefs['referrals'], fn($r) => $r['userId'] === 'BUY0002'))[0] ?? null;
  $buy7Row = array_values(array_filter($admRefs['referrals'], fn($r) => $r['userId'] === 'BUY0007'))[0] ?? null;
  check($buy2Row !== null && (float)$buy2Row['reward'] === 50.0 && $buy7Row !== null && (float)$buy7Row['reward'] === 0.0, 'admin_referrals maps r.reward_paise to INR reward field');
  check(($admRefs['planReferralRewards']['summary']['totalEligibleReferrals'] ?? 0) === 10, 'admin_referrals exposes planReferralRewards dashboard');
  $_GET = ['q' => 'BUY0002'];
  $admRefsFiltered = call_controller(fn() => admin_referrals())['data'];
  check(count($admRefsFiltered['referrals']) === 1 && $admRefsFiltered['referrals'][0]['userId'] === 'BUY0002' && (float)$admRefsFiltered['referrals'][0]['reward'] === 50.0, 'admin_referrals supports q filter alongside reward field');
  $_GET = $prevGet;

  check((int)$p->query('SELECT COUNT(*) FROM plan_referral_awards')->fetchColumn() === $awardsBeforeReads, 'Read endpoints never insert referral awards');
  check((int)$p->query('SELECT withdrawable_paise FROM wallets WHERE user_id = 1')->fetchColumn() === $w1BeforeReads, 'Read endpoints never mutate wallets');

  // Admin plan create/update + validation + status-only toggle + dedicated PUT /admin/plan-referrals/{id}
  $planCountBefore = (int)$p->query('SELECT COUNT(*) FROM plans')->fetchColumn();
  expect_api_error(
    fn() => admin_plan_create(),
    422,
    'validation',
    ['referralRewards'],
    ['name' => 'Bad Shape', 'icon' => 'gem', 'price' => 300, 'daily' => 30, 'duration' => 10, 'referralRewards' => 'invalid']
  );
  expect_api_error(
    fn() => admin_plan_create(),
    422,
    'validation',
    ['reward1'],
    ['name' => 'Bad Plan', 'icon' => 'gem', 'price' => 300, 'daily' => 30, 'duration' => 10, 'referralRewards' => ['enabled' => true, 'reward1' => 0, 'reward2' => 20, 'reward3' => 30]]
  );
  check((int)$p->query('SELECT COUNT(*) FROM plans')->fetchColumn() === $planCountBefore, 'Invalid referralRewards aborts admin_plan_create before DB write');

  $created = call_controller(
    fn() => admin_plan_create(),
    ['name' => 'Gold Plan', 'icon' => 'crown', 'price' => 1000, 'daily' => 120, 'duration' => 15, 'status' => 'active', 'referralRewards' => ['enabled' => true, 'reward1' => 120, 'reward2' => 180, 'reward3' => 250]]
  );
  check($created['status'] === 201 && $created['data']['plan']['referralRewards'] === ['enabled' => true, 'reward1' => 120, 'reward2' => 180, 'reward3' => 250], 'admin_plan_create persists referralRewards atomically');
  $goldId = (string)$created['data']['plan']['id'];

  $createdDefault = call_controller(
    fn() => admin_plan_create(),
    ['name' => 'Starter Plan', 'icon' => 'zap', 'price' => 150, 'daily' => 15, 'duration' => 7]
  );
  check($createdDefault['status'] === 201 && $createdDefault['data']['plan']['referralRewards'] === ['enabled' => false, 'reward1' => 0, 'reward2' => 0, 'reward3' => 0], 'admin_plan_create without referralRewards defaults disabled 0/0/0');
  $starterId = (string)$createdDefault['data']['plan']['id'];

  $toggled = call_controller(fn() => admin_plan_update($goldId), ['status' => 'inactive']);
  check($toggled['data']['plan']['status'] === 'inactive' && $toggled['data']['plan']['referralRewards'] === ['enabled' => true, 'reward1' => 120, 'reward2' => 180, 'reward3' => 250], 'Status-only plan toggle preserves existing plan_referral_rewards');

  $editedNoRef = call_controller(
    fn() => admin_plan_update($goldId),
    ['name' => 'Gold Edited', 'icon' => 'crown', 'price' => 1100, 'daily' => 130, 'duration' => 18, 'status' => 'active']
  );
  check($editedNoRef['data']['plan']['name'] === 'Gold Edited' && $editedNoRef['data']['plan']['referralRewards'] === ['enabled' => true, 'reward1' => 120, 'reward2' => 180, 'reward3' => 250], 'Full plan edit omitting referralRewards preserves existing plan_referral_rewards');

  expect_api_error(
    fn() => admin_plan_update($goldId),
    422,
    'validation',
    ['reward2'],
    ['name' => 'Should Not Save', 'icon' => 'crown', 'price' => 1000, 'daily' => 120, 'duration' => 15, 'status' => 'active', 'referralRewards' => ['enabled' => true, 'reward1' => 100, 'reward2' => 1000001, 'reward3' => 250]]
  );
  $goldDbName = (string)$p->query("SELECT name FROM plans WHERE id = $goldId")->fetchColumn();
  check($goldDbName === 'Gold Edited', 'Invalid referralRewards aborts admin_plan_update before DB write');

  $updated = call_controller(
    fn() => admin_plan_update($goldId),
    ['name' => 'Gold Plus', 'icon' => 'crown', 'price' => 1200, 'daily' => 150, 'duration' => 20, 'status' => 'active', 'referralRewards' => ['enabled' => true, 'reward1' => 140, 'reward2' => 200, 'reward3' => 300]]
  );
  check($updated['data']['plan']['name'] === 'Gold Plus' && $updated['data']['plan']['referralRewards'] === ['enabled' => true, 'reward1' => 140, 'reward2' => 200, 'reward3' => 300], 'admin_plan_update persists plan and referralRewards atomically');

  // Dedicated PUT /admin/plan-referrals/{id} endpoint
  $adminRoutesMap = require dirname(__DIR__) . '/api/v1/controllers/admin.routes.php';
  expect_api_error(fn() => $adminRoutesMap['PUT /admin/plan-referrals/{id}'](['id' => 'abc']), 404, 'not_found', [], ['enabled' => false, 'reward1' => 0, 'reward2' => 0, 'reward3' => 0]);
  expect_api_error(fn() => admin_plan_referral_update('99999'), 404, 'not_found', [], ['enabled' => false, 'reward1' => 0, 'reward2' => 0, 'reward3' => 0]);
  expect_api_error(
    fn() => admin_plan_referral_update($goldId),
    422,
    'validation',
    ['reward1', 'reward2', 'reward3'],
    ['enabled' => true, 'reward1' => 0, 'reward2' => '50', 'reward3' => 1000001]
  );
  expect_api_error(
    fn() => admin_plan_referral_update($goldId),
    422,
    'validation',
    ['enabled', 'reward1'],
    ['enabled' => 'true', 'reward1' => -1, 'reward2' => 10, 'reward3' => 20]
  );

  $GLOBALS['test_admin_logs'] = [];
  $refDisabled = call_controller(
    fn() => admin_plan_referral_update($goldId),
    ['enabled' => false, 'reward1' => 0, 'reward2' => 0, 'reward3' => 0]
  );
  check($refDisabled['data']['planReferral'] === ['planId' => $goldId, 'planName' => 'Gold Plus', 'enabled' => false, 'reward1' => 0, 'reward2' => 0, 'reward3' => 0], 'admin_plan_referral_update allows 0/0/0 when disabled');
  $refBoundary = call_controller(
    fn() => admin_plan_referral_update($goldId),
    ['enabled' => true, 'reward1' => 1, 'reward2' => 1000000, 'reward3' => 500]
  );
  check($refBoundary['data']['planReferral'] === ['planId' => $goldId, 'planName' => 'Gold Plus', 'enabled' => true, 'reward1' => 1, 'reward2' => 1000000, 'reward3' => 500], 'admin_plan_referral_update accepts boundary min 1 and max 1000000 when enabled');
  $refEnabled = call_controller(
    fn() => admin_plan_referral_update($goldId),
    ['enabled' => true, 'reward1' => 111, 'reward2' => 222, 'reward3' => 333]
  );
  check($refEnabled['data']['planReferral'] === ['planId' => $goldId, 'planName' => 'Gold Plus', 'enabled' => true, 'reward1' => 111, 'reward2' => 222, 'reward3' => 333], 'admin_plan_referral_update saves enabled positive rewards');
  check((int)$p->query("SELECT updated_by_admin_id FROM plan_referral_rewards WHERE plan_id = $goldId")->fetchColumn() === 1, 'plan_referral_rewards records updated_by_admin_id');
  check(count($GLOBALS['test_admin_logs']) === 3 && $GLOBALS['test_admin_logs'][2]['action'] === 'plan_referral_update', 'admin_plan_referral_update records admin activity log');

  // Soft-deleted plans return 404 on referral/plan updates and disappear from plan dashboards
  $deleted = call_controller(fn() => admin_plan_delete($starterId));
  check(($deleted['data']['deleted'] ?? false) === true, 'admin_plan_delete soft-deletes Starter Plan');
  expect_api_error(fn() => admin_plan_update($starterId), 404, 'not_found', [], ['status' => 'active']);
  expect_api_error(fn() => admin_plan_referral_update($starterId), 404, 'not_found', [], ['enabled' => false, 'reward1' => 0, 'reward2' => 0, 'reward3' => 0]);
  $adminPlansAfterDelete = plan_referral_admin_dashboard($p)['plans'];
  check(count(array_filter($adminPlansAfterDelete, fn($x) => $x['planId'] === $starterId)) === 0, 'Soft-deleted plan is excluded from admin plan referral dashboard');

  // Disabled plan with prior user earnings remains visible in user dashboard with nextReward = 0
  plan_referral_upsert_config($p, 2, ['enabled' => false, 'reward1' => 100, 'reward2' => 150, 'reward3' => 200], 1);
  $u1AfterDisable = plan_referral_user_dashboard($p, 1);
  $silverRowU1 = array_values(array_filter($u1AfterDisable['planReferrals'], fn($x) => $x['planId'] === '2'))[0] ?? null;
  check($silverRowU1 !== null && $silverRowU1['enabled'] === false && $silverRowU1['nextReward'] === 0 && (float)$silverRowU1['totalEarnings'] === 100.0, 'User with prior earnings still sees disabled plan with nextReward = 0');
  $buyer2Dash = plan_referral_user_dashboard($p, 2);
  check(count(array_filter($buyer2Dash['planReferrals'], fn($x) => $x['planId'] === '2')) === 0, 'User with zero prior earnings does not see disabled plan');
  unset($GLOBALS['test_user_row'], $GLOBALS['test_body']);
}

echo "ALL $passed PLAN REFERRAL REWARDS ASSERTIONS PASSED\n";

