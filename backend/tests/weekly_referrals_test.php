<?php
declare(strict_types=1);
if (PHP_SAPI !== 'cli') exit;
require dirname(__DIR__) . '/api/v1/services/downline.php';
function check(bool $ok, string $label): void { if (!$ok) throw new RuntimeException($label); }
$now = strtotime('2026-11-30 18:06:00 UTC');
$week = referral_week($now);
check($week['start'] === '2026-11-29 18:30:00' && $week['end'] === '2026-12-06 18:30:00', 'Monday–Sunday week follows IST, not server timezone');
$make = fn($id, $date, $until = null, $invested = false, $deleted = null, $owner = 'PB1') => ['member_id'=>$id, 'owner_id'=>$owner, 'owner_name'=>$owner, 'created_at'=>$date, 'active_until'=>$until, 'has_investment'=>$invested, 'deleted_at'=>$deleted];
$first = $make(1, $week['start'], '2026-12-01 00:00:00', true);
$rows = [$first, $first, $make(2, '2026-11-30 10:00:00', null, true), $make(3, '2026-11-30 11:00:00'), $make(4, '2026-11-29 18:29:59', '2026-12-01', true), $make(5, $week['end']), $make(6, '2026-11-30 11:00:00', '2026-12-01', true, '2026-11-30'), $make(7, '2026-11-30 18:07:00'), $make(8, '2026-11-30 10:00:00', '2026-11-30 18:06:00', true, null, 'PB2')];
$out = weekly_referral_performance($rows, $now);
$owners = array_column($out['users'], null, 'id');
check($owners['PB1']['invited'] === 3, 'Only current-week non-deleted distinct direct invitees count; future dates excluded');
check($owners['PB1']['active'] === 1, 'Active requires a currently unexpired purchased plan, not merely a past investment');
check($owners['PB1']['invested'] === 2, 'Invested includes completed plans and counts each member only once');
check($owners['PB2']['invited'] === 1 && $owners['PB2']['active'] === 0 && $owners['PB2']['invested'] === 1, 'Counts stay scoped to the correct inviter; expiry is inactive');
check(weekly_referral_performance([], $now)['users'] === [], 'Empty week has no fabricated performance');
echo "6 weekly referral rules passed\n";