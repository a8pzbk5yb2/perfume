<?php
declare(strict_types=1);
if (PHP_SAPI !== 'cli') exit;

require dirname(__DIR__) . '/api/v1/services/ledger.php';
require dirname(__DIR__) . '/api/v1/services/analytics.php';

$passed = 0;
function check(bool $ok, string $rule): void {
  global $passed;
  if (!$ok) throw new RuntimeException($rule);
  $passed++;
}

// Fixed IST anchor: 2026-12-07 12:00:00 IST (06:30:00 UTC)
$now = new DateTimeImmutable('2026-12-07 06:30:00', new DateTimeZone('UTC'));

// 1. Daily window bounds convert IST midnight to UTC accurately
$b7 = analytics_daily_window_bounds(7, $now);
check($b7['startIst']->format('Y-m-d') === '2026-12-01', '7-day IST window starts 2026-12-01');
check($b7['todayIst']->format('Y-m-d') === '2026-12-07', '7-day IST window ends 2026-12-07');
check($b7['startUtc'] === '2026-11-30 18:30:00', '7-day UTC lower bound is 2026-11-30 18:30:00');
check($b7['endUtc'] === '2026-12-07 18:30:00', '7-day UTC exclusive upper bound is 2026-12-07 18:30:00');

// 2. Daily series pads missing IST days with 0 and converts paise to INR cleanly
$rev = analytics_build_daily_series(['2026-12-02' => 15000, '2026-12-07' => 25000], 7, $now, true);
check(count($rev) === 7, 'Daily revenue series emits all 7 continuous days');
check($rev[0] === ['m' => '2026-12-01', 'v' => 0.0], 'Day without revenue is padded to 0.0');
check($rev[1] === ['m' => '2026-12-02', 'v' => 150.0], 'Day 2 revenue converts 15000 paise -> ₹150');
check($rev[6] === ['m' => '2026-12-07', 'v' => 250.0], 'Today IST revenue appears as last point');

// 3. Daily cumulative investment series carries prior all-time balance cleanly
$invDaily = analytics_build_daily_investment_series([
  '2026-12-03' => ['count' => 2, 'paise' => 110000],
  '2026-12-06' => ['count' => 1, 'paise' => 50000],
], 40000, 7, $now);
check(count($invDaily) === 7, 'Investment growth series emits 7 continuous IST days');
check($invDaily[0]['cum'] === 400.0 && $invDaily[0]['value'] === 0.0, 'Window start carries prior ₹400 cumulative base');
check($invDaily[2] === ['m' => '2026-12-03', 'count' => 2, 'value' => 1100.0, 'cum' => 1500.0], 'Day 3 adds ₹1100 -> ₹1500 cum');
check($invDaily[5] === ['m' => '2026-12-06', 'count' => 1, 'value' => 500.0, 'cum' => 2000.0], 'Day 6 adds ₹500 -> ₹2000 cum');
check($invDaily[6]['cum'] === 2000.0 && $invDaily[6]['count'] === 0, 'Day 7 holds ₹2000 cumulative total');

// 4. Monthly investment statistics cover consecutive recent IST months (never 1 orphan month)
$invMonthly = analytics_build_monthly_investment_series([
  '2026-10' => ['count' => 3, 'paise' => 150000],
  '2026-12' => ['count' => 5, 'paise' => 300000],
], 12, $now);
check(count($invMonthly) === 12, 'Monthly series spans 12 consecutive IST months');
check($invMonthly[0]['m'] === '2026-01' && $invMonthly[0]['count'] === 0 && $invMonthly[0]['value'] === 0.0, 'Oldest slot in 12M window is 2026-01 padded 0');
check($invMonthly[9] === ['m' => '2026-10', 'count' => 3, 'value' => 1500.0], 'Oct 2026 preserves count and INR amount');
check($invMonthly[11] === ['m' => '2026-12', 'count' => 5, 'value' => 3000.0], 'Latest slot is 2026-12');

// 5. IST month bucket & date range helpers handle UTC -> IST boundary
check(analytics_iso_to_ist_month('2026-11-30T19:00:00Z') === '2026-12', '19:00 UTC on Nov 30 belongs to Dec IST');
check(analytics_iso_to_ist_month('2026-11-30T18:29:59Z') === '2026-11', '18:29:59 UTC on Nov 30 stays in Nov IST');
check(analytics_ist_date_range_utc('2026-12-07', '2026-12-07') === ['fromUtc' => '2026-12-06 18:30:00', 'toUtc' => '2026-12-07 18:29:59'], 'IST date filter bounds convert to exact UTC range');

if (in_array('--with-db', $argv, true)) {
  $name = getenv('PB_TEST_DB_NAME') ?: 'powerbank_analytics_test';
  if (!preg_match('/^[a-zA-Z0-9_]+_test$/', $name)) {
    throw new RuntimeException('Use an isolated _test database');
  }
  function app_config(): array {
    global $name;
    return ['db' => ['host' => '127.0.0.1', 'port' => (int)(getenv('PB_TEST_DB_PORT') ?: 33307), 'name' => $name, 'user' => 'root', 'pass' => '']];
  }
  require dirname(__DIR__) . '/api/v1/config/database.php';

  $p = db();
  if ($p->query('SHOW TABLES')->fetchColumn()) throw new RuntimeException('Test database must be empty');
  foreach (['001_schema.sql', '005_money_mxpay.sql', '009_plan_image.sql', '011_joining_bonus.sql', '012_gift_codes.sql', '015_plan_referral_rewards.sql'] as $file) {
    $p->exec((string)file_get_contents(dirname(__DIR__) . '/database/migrations/' . $file));
  }
  $p->exec("INSERT INTO plans (id, name, display_price, display_daily, duration_days, status) VALUES (1, 'Starter', 100, 10, 10, 'active')");

  $hash = password_hash('local-test-only', PASSWORD_DEFAULT);
  $us = $p->prepare('INSERT INTO users (id, public_id, full_name, mobile, password_hash, created_at, deleted_at) VALUES (?, ?, ?, ?, ?, ?, ?)');
  // User 1 signed up 2026-12-05 18:30:00 UTC (= 2026-12-06 00:00:00 IST)
  $us->execute([1, 'U1', 'Dec6 User', '9000000001', $hash, '2026-12-05 18:30:00', null]);
  // User 2 signed up 2026-12-07 04:00:00 UTC (= 2026-12-07 IST)
  $us->execute([2, 'U2', 'Dec7 User', '9000000002', $hash, '2026-12-07 04:00:00', null]);
  // User 3 soft-deleted (must NOT count in userGrowthSeries)
  $us->execute([3, 'U3', 'Deleted User', '9000000003', $hash, '2026-12-07 05:00:00', '2026-12-07 05:30:00']);

  $ds = $p->prepare('INSERT INTO deposits (order_id, user_id, amount_paise, status, created_at, paid_at) VALUES (?, ?, ?, ?, ?, ?)');
  // Paid 2026-11-30 19:00:00 UTC (= 2026-12-01 00:30:00 IST)
  $ds->execute(['DEP1', 1, 50000, 'success', '2026-11-30 18:00:00', '2026-11-30 19:00:00']);
  // Pending / failed deposits excluded
  $ds->execute(['DEP2', 1, 90000, 'pending', '2026-12-07 05:00:00', null]);
  $ds->execute(['DEP3', 2, 70000, 'failed', '2026-12-07 05:10:00', null]);
  // Paid today IST
  $ds->execute(['DEP4', 2, 120000, 'success', '2026-12-07 06:00:00', '2026-12-07 06:05:00']);

  $is = $p->prepare('INSERT INTO investments (public_id, user_id, plan_id, amount_paise, daily_paise, duration_days, status, started_at) VALUES (?, ?, 1, ?, 1000, 10, ?, ?)');
  // Prior investment before 7D window (2026-11-29 IST -> ₹200 base)
  $is->execute(['INV0', 1, 20000, 'active', '2026-11-29 10:00:00']);
  // Inside 7D window & Dec IST boundary (2026-11-30 19:00:00 UTC -> 2026-12-01 IST -> ₹300)
  $is->execute(['INV1', 1, 30000, 'active', '2026-11-30 19:00:00']);
  // Today IST (2026-12-07 IST -> ₹500)
  $is->execute(['INV2', 2, 50000, 'completed', '2026-12-07 04:30:00']);

  $ovSeries = admin_overview_daily_series($p, 7, $now);
  $revMap = array_column($ovSeries['revenueSeries'], 'v', 'm');
  $ugMap = array_column($ovSeries['userGrowthSeries'], 'v', 'm');
  check(count($ovSeries['revenueSeries']) === 7, 'DB overview revenueSeries returns 7 IST days');
  check($revMap['2026-12-01'] === 500.0 && $revMap['2026-12-07'] === 1200.0 && $revMap['2026-12-02'] === 0.0, 'DB revenueSeries maps paid_at UTC->IST and excludes failed/pending');
  check($ugMap['2026-12-06'] === 1 && $ugMap['2026-12-07'] === 1 && $ugMap['2026-12-05'] === 0, 'DB userGrowthSeries maps IST midnight boundary and excludes soft-deleted users');

  $invSeries = admin_investments_series($p, 7, 12, $now);
  $daily = $invSeries['daily'];
  $monthly = $invSeries['monthly'];
  check(count($daily) === 7, 'DB investment daily series returns 7 IST days');
  check($daily[0] === ['m' => '2026-12-01', 'count' => 1, 'value' => 300.0, 'cum' => 500.0], 'DB Dec 1 includes prior ₹200 + ₹300 = ₹500 cum');
  check($daily[6] === ['m' => '2026-12-07', 'count' => 1, 'value' => 500.0, 'cum' => 1000.0], 'DB Dec 7 updates cum to ₹1000');
  $mMap = [];
  foreach ($monthly as $row) $mMap[$row['m']] = $row;
  check(count($monthly) === 12, 'DB monthly investment statistics return 12 continuous IST months');
  check($mMap['2026-11'] === ['m' => '2026-11', 'count' => 1, 'value' => 200.0], 'DB Nov 2026 reflects INV0 only');
  check($mMap['2026-12'] === ['m' => '2026-12', 'count' => 2, 'value' => 800.0], 'DB Dec 2026 includes INV1 (Nov 30 19:00 UTC = Dec 1 IST) + INV2');
}

echo "ALL $passed ADMIN ANALYTICS ASSERTIONS PASSED\n";

