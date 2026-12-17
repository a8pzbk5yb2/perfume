<?php
declare(strict_types=1);
if (PHP_SAPI !== 'cli') exit;

$name = getenv('PB_TEST_DB_NAME') ?: 'powerbank_claim_test';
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

// Pure level-label assertions (always verified without requiring MySQL)
check(referral_history_label('Level B (8%) commission · Starter · Day 1') === 'Level B Income', 'Maps Level B commission note to Level B Income');
check(referral_history_label('Level C daily earnings commission (4%), member 3') === 'Level C Income', 'Maps Level C commission note to Level C Income');
check(referral_history_label('Level D (2%) commission · Gold · Day 4') === 'Level D Income', 'Maps Level D commission note to Level D Income');
check(referral_history_label('Legacy invite reward') === 'Referral Bonus', 'Falls back to Referral Bonus when note lacks level prefix');

// Pure midnight 24:00 IST reset assertions (18:30 UTC == 00:00 IST next day)
$beforeMidnight = strtotime('2026-12-03 18:29:00 UTC'); // 23:59 IST on Dec 3
$atMidnight = strtotime('2026-12-03 18:30:00 UTC');     // 00:00 IST on Dec 4

$boughtToday = ['status' => 'active', 'duration_days' => 30, 'days_credited' => 0, 'started_at' => '2026-12-03 05:00:00', 'last_credited_at' => null];
$sToday = investment_claim_state($boughtToday, $beforeMidnight);
check($sToday['canClaim'] === false && $sToday['reason'] === 'cooldown' && $sToday['nextClaimAtTs'] === $atMidnight, 'Fresh purchase locks until 24:00 IST tonight');
check(investment_claim_state($boughtToday, $atMidnight)['canClaim'] === true, 'Day 1 unlocks right at 24:00 IST midnight');

$boughtYesterday = ['status' => 'active', 'duration_days' => 30, 'days_credited' => 0, 'started_at' => '2026-12-01 18:20:00', 'last_credited_at' => null];
check(investment_claim_state($boughtYesterday, $beforeMidnight)['canClaim'] === true, 'Due investment remains claimable after skipped days');

$claimedLateToday = [
  'status' => 'active',
  'duration_days' => 30,
  'days_credited' => 1,
  'started_at' => '2026-12-01 05:00:00',
  'last_credited_at' => '2026-12-03 16:00:00', // 21:30 IST on Dec 3
];
$sClaimed = investment_claim_state($claimedLateToday, $beforeMidnight);
check($sClaimed['canClaim'] === false && $sClaimed['nextClaimAtTs'] === $atMidnight, 'Claiming locks until tonight 24:00 IST');
check(investment_claim_state($claimedLateToday, $atMidnight)['canClaim'] === true, 'Claim resets right at 24:00 IST even if previous claim was at 21:30 IST');

$done = ['status' => 'completed', 'duration_days' => 30, 'days_credited' => 30, 'started_at' => '2026-11-01 05:00:00', 'last_credited_at' => '2026-12-03 10:00:00'];
$sDone = investment_claim_state($done, $atMidnight);
check($sDone['canClaim'] === false && $sDone['reason'] === 'completed' && $sDone['nextClaimAt'] === null, 'Completed investments have no further claims');

check(daily_referral_commission(10000, 'B') === 800 && daily_referral_commission(10000, 'C') === 400 && daily_referral_commission(10000, 'D') === 200, 'Level B=8%, C=4%, D=2% daily rates stay exact');

if (in_array('--with-db', $argv, true)) {
  require dirname(__DIR__) . '/api/v1/controllers/MoneyController.php';
  $p = db();
  if ($p->query('SHOW TABLES')->fetchColumn()) throw new RuntimeException('Test database must be empty');
  foreach (['001_schema.sql', '005_money_mxpay.sql', '007_referral_commissions.sql', '009_plan_image.sql'] as $file) {
    $p->exec((string)file_get_contents(dirname(__DIR__) . '/database/migrations/' . $file));
  }
  $p->exec("INSERT INTO plans (id, name, icon, image_url, display_price, display_daily, duration_days) VALUES (1,'Silver Plan','star','https://i.ibb.co/plan/silver.png',500,100,2)");
  $u = $p->prepare('INSERT INTO users (id, public_id, full_name, mobile, password_hash) VALUES (?, ?, ?, ?, ?)');
  for ($id = 1; $id <= 4; $id++) {
    $u->execute([$id, sprintf('TEST%04d', $id), "User $id", sprintf('90000000%02d', $id), password_hash('local-test-only', PASSWORD_DEFAULT)]);
    ensure_wallet($p, $id);
  }
  $p->exec("INSERT INTO invitation_codes (id, code) VALUES (1, 'TESTCODE')");
  $r = $p->prepare('INSERT INTO referrals (referred_user_id, referrer_user_id, invitation_code_id) VALUES (?,?,1)');
  $r->execute([1, 2]);
  $r->execute([2, 3]);
  $r->execute([3, 4]);
  $p->prepare("INSERT INTO investments (public_id, user_id, plan_id, amount_paise, daily_paise, duration_days, started_at) VALUES ('INV_CLAIM1',1,1,50000,10000,2,DATE_SUB(UTC_TIMESTAMP(), INTERVAL 90000 SECOND))")->execute();

  $res = claim_investment_day(1, 'INV_CLAIM1');
  check($res['claimedPaise'] === 10000 && (int)$res['day'] === 1 && $res['investmentRow']['plan_image_url'] === 'https://i.ibb.co/plan/silver.png', 'Claim returns plan image metadata and credits Day 1 daily income');
  check((int)$p->query('SELECT withdrawable_paise FROM wallets WHERE user_id = 2')->fetchColumn() === 800, 'Level B inviter receives 8% on claim');
  check((int)$p->query('SELECT withdrawable_paise FROM wallets WHERE user_id = 3')->fetchColumn() === 400, 'Level C inviter receives 4% on claim');
  check((int)$p->query('SELECT withdrawable_paise FROM wallets WHERE user_id = 4')->fetchColumn() === 200, 'Level D inviter receives 2% on claim');

  $labels = [];
  foreach ([2, 3, 4] as $uid) {
    $s = $p->prepare("SELECT * FROM wallet_transactions WHERE user_id = ? AND type = 'referral' ORDER BY id DESC LIMIT 1");
    $s->execute([$uid]);
    $labels[] = tx_out($s->fetch())['type'];
  }
  check($labels === ['Level B Income', 'Level C Income', 'Level D Income'], 'Transaction history API labels each referral credit by exact level name');

  $cooldownBlocked = false;
  try { claim_investment_day(1, 'INV_CLAIM1'); } catch (ApiError $e) {
    $cooldownBlocked = $e->status === 409 && $e->errCode === 'claim_cooldown';
  }
  check($cooldownBlocked, 'Immediate repeat claim before 24:00 fails with 409 cooldown error');
}

echo "OK ($passed assertions)\n";
