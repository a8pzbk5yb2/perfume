<?php
declare(strict_types=1);
function referral_plan_active(?string $until, int $now): bool {
  return $until !== null && strtotime($until . ' UTC') > $now;
}
function referral_week(int $now): array {
  $local = (new DateTimeImmutable('@' . $now))->setTimezone(new DateTimeZone('Asia/Kolkata'));
  $start = $local->setTime(0, 0)->modify('-' . ((int)$local->format('N') - 1) . ' days');
  $end = $start->modify('+7 days');
  $utc = new DateTimeZone('UTC');
  return ['start'=>$start->setTimezone($utc)->format('Y-m-d H:i:s'),
    'end'=>$end->setTimezone($utc)->format('Y-m-d H:i:s'),
    'label'=>$start->format('d M Y') . ' – ' . $end->modify('-1 day')->format('d M Y') . ' (IST)'];
}
function weekly_referral_performance(array $rows, int $now): array {
  $week = referral_week($now); $owners = []; $seen = [];
  foreach ($rows as $r) {
    if ($r['deleted_at'] !== null || $r['created_at'] < $week['start'] || $r['created_at'] >= $week['end'] || strtotime($r['created_at'] . ' UTC') > $now) continue;
    $member = (string)$r['member_id'];
    if (isset($seen[$member])) continue;
    $seen[$member] = true; $id = (string)$r['owner_id'];
    $owners[$id] ??= ['id'=>$id, 'name'=>$r['owner_name'], 'invited'=>0, 'active'=>0, 'invested'=>0];
    $owners[$id]['invited']++;
    if (referral_plan_active($r['active_until'], $now)) $owners[$id]['active']++;
    if ((bool)$r['has_investment']) $owners[$id]['invested']++;
  }
  $items = array_values($owners);
  usort($items, fn($a, $b) => ($b['active'] <=> $a['active']) ?: ($b['invited'] <=> $a['invited']) ?: strcmp($a['id'], $b['id']));
  return ['label'=>$week['label'], 'users'=>$items];
}
function admin_weekly_referrals(PDO $p, string $search, int $now): array {
  $week = referral_week($now);
  $where = ''; $params = [$week['start'], $week['end']];
  if ($search !== '') { $where = ' AND (ru.full_name LIKE ? OR ru.public_id LIKE ?)'; $like = like_esc($search); array_push($params, $like, $like); }
  $s = $p->prepare("SELECT ru.public_id AS owner_id, ru.full_name AS owner_name, u.id AS member_id, u.deleted_at, r.created_at,
    (SELECT MAX(DATE_ADD(i.started_at, INTERVAL i.duration_days DAY)) FROM investments i WHERE i.user_id=u.id AND i.status='active') AS active_until,
    EXISTS(SELECT 1 FROM investments i WHERE i.user_id=u.id) AS has_investment
    FROM referrals r JOIN users u ON u.id=r.referred_user_id JOIN users ru ON ru.id=r.referrer_user_id
    WHERE u.deleted_at IS NULL AND ru.deleted_at IS NULL AND r.created_at>=? AND r.created_at<?" . $where);
  $s->execute($params);
  return weekly_referral_performance($s->fetchAll(), $now);
}
function downline_levels(int $root, callable $fetch, int $now): array {
  $levels = ['B'=>[], 'C'=>[], 'D'=>[]]; $parents = [$root]; $seen = [$root=>true];
  foreach (array_keys($levels) as $level) {
    if (!$parents) break;
    $next = [];
    foreach ($fetch($parents) as $r) {
      $id = (int)$r['id']; if (isset($seen[$id])) continue;
      $seen[$id] = true; $next[] = $id;
      if ($r['deleted_at'] !== null) continue;
      $levels[$level][] = ['id'=>$r['public_id'], 'name'=>$r['full_name'],
        'mobile'=>preg_replace('/\D/', '', $r['country_code'] . $r['mobile']),
        'status'=>referral_plan_active($r['active_until'], $now) ? 'active' : 'inactive',
        'joined'=>iso_utc($r['created_at']), 'invested'=>paise_to_inr((int)$r['invested']),
        'earned'=>paise_to_inr((int)$r['earned']), 'reward'=>paise_to_inr((int)$r['reward_paise'])];
    }
    $parents = $next;
  }
  return $levels;
}
function referral_downline(PDO $p, int $uid): array {
  $levels = downline_levels($uid, function(array $parents) use ($p): array {
    $rows = [];
    foreach (array_chunk($parents, 500) as $chunk) {
      $ph = implode(',', array_fill(0,count($chunk),'?'));
      $s = $p->prepare("SELECT u.id,u.public_id,u.full_name,u.country_code,u.mobile,u.deleted_at,r.created_at,r.reward_paise,
        (SELECT MAX(DATE_ADD(i.started_at, INTERVAL i.duration_days DAY)) FROM investments i WHERE i.user_id=u.id AND i.status='active') AS active_until,
        (SELECT COALESCE(SUM(i.amount_paise),0) FROM investments i WHERE i.user_id=u.id) AS invested,
        (SELECT COALESCE(SUM(i.daily_paise*i.days_credited),0) FROM investments i WHERE i.user_id=u.id) AS earned
        FROM referrals r JOIN users u ON u.id=r.referred_user_id WHERE r.referrer_user_id IN ($ph) ORDER BY r.id DESC");
      $s->execute($chunk); array_push($rows,...$s->fetchAll());
    }
    return $rows;
  }, time());
  $stats=[];
  foreach($levels as $level=>$members) {
    $active=count(array_filter($members,fn($m)=>$m['status']==='active'));
    $stats[$level]=['total'=>count($members),'active'=>$active,'inactive'=>count($members)-$active,
      'invested'=>array_sum(array_column($members,'invested')),'earned'=>array_sum(array_column($members,'earned'))];
  }
  return ['members'=>$levels,'stats'=>$stats];
}
