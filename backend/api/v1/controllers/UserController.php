<?php
declare(strict_types=1);
/** Phase 3: user dashboard, profile, settings, plans, referrals and notifications. */

function plan_out(array $p): array {
  $days = (int)$p['duration_days'];
  $hasPr = isset($p['prr_enabled']) || isset($p['prr_reward_1_paise']) || isset($p['prr_reward_2_paise']) || isset($p['prr_reward_3_paise']);
  $referralRewards = ($hasPr && function_exists('plan_referral_out_from_row'))
    ? plan_referral_out_from_row($p)
    : ['enabled' => false, 'reward1' => 0, 'reward2' => 0, 'reward3' => 0];
  return [
    'id' => (string)$p['id'],
    'name' => $p['name'],
    'icon' => $p['icon'],
    'imageUrl' => $p['image_url'] ?? null,
    'price' => (int)$p['display_price'],
    'daily' => (int)$p['display_daily'],
    'duration' => $days,
    'validity' => "$days days",
    'description' => $p['description'],
    'status' => $p['status'],
    'sortOrder' => (int)$p['sort_order'],
    'referralRewards' => $referralRewards,
  ];
}

function notification_out(array $n, bool $forAdmin = false): array {
  $title = (string)$n['title'];
  $body = (string)$n['body'];
  return [
    'id' => (string)$n['id'],
    'title' => $forAdmin ? $title : user_safe_payment_text($title),
    'body' => $forAdmin ? $body : user_safe_payment_text($body),
    'audience' => $n['audience'],
    'date' => iso_utc($n['created_at']),
    'read' => (bool)($n['is_read'] ?? 0),
  ];
}

function user_invite_code(int $userId, string $fallback): string {
  $s = db()->prepare('SELECT code FROM invitation_codes WHERE owner_user_id = ? AND deleted_at IS NULL ORDER BY id ASC LIMIT 1');
  $s->execute([$userId]);
  $code = $s->fetchColumn();
  return is_string($code) && $code !== '' ? $code : $fallback;
}

function referral_income_breakdown(PDO $p, int $uid, ?int $directBonusPaise = null): array {
  if ($directBonusPaise === null) {
    $bs = $p->prepare('SELECT COALESCE(SUM(r.reward_paise), 0) FROM referrals r JOIN users u ON u.id = r.referred_user_id WHERE r.referrer_user_id = ? AND u.deleted_at IS NULL');
    $bs->execute([$uid]);
    $directBonusPaise = (int)$bs->fetchColumn();
  }
  $levels = ['B' => 0, 'C' => 0, 'D' => 0];
  $c = $p->prepare('SELECT level, COALESCE(SUM(amount_paise),0) AS total FROM referral_commissions WHERE beneficiary_user_id = ? GROUP BY level');
  $c->execute([$uid]);
  foreach ($c->fetchAll() as $row) {
    if (isset($levels[$row['level']])) $levels[$row['level']] = (int)$row['total'];
  }
  $commissionPaise = array_sum($levels);
  return [
    'bonusPaise' => $directBonusPaise,
    'commissionPaise' => $commissionPaise,
    'levels' => $levels,
    'teamIncome' => paise_to_inr($directBonusPaise + $commissionPaise),
  ];
}

const PLAN_SELECT_JOIN_REF = "SELECT p.*, prr.enabled AS prr_enabled, prr.reward_1_paise AS prr_reward_1_paise, prr.reward_2_paise AS prr_reward_2_paise, prr.reward_3_paise AS prr_reward_3_paise FROM plans p LEFT JOIN plan_referral_rewards prr ON prr.plan_id = p.id";

function user_plans(): never {
  $rows = db()->query(PLAN_SELECT_JOIN_REF . " WHERE p.status = 'active' AND p.deleted_at IS NULL ORDER BY p.sort_order ASC, p.id ASC")->fetchAll();
  ok(['plans' => array_map('plan_out', $rows)]);
}

function user_dashboard(): never {
  $u = require_user();
  $uid = (int)$u['id'];
  $p = db();
  ensure_wallet($p, $uid);

  $ws = $p->prepare('SELECT * FROM wallets WHERE user_id = ?');
  $ws->execute([$uid]);
  $wallet = $ws->fetch();

  $ps = $p->prepare('SELECT display_name, city, avatar_url FROM user_profiles WHERE user_id = ?');
  $ps->execute([$uid]);
  $prof = $ps->fetch() ?: [];

  $ss = $p->prepare('SELECT notify_push, notify_sms, language FROM user_settings WHERE user_id = ?');
  $ss->execute([$uid]);
  $sett = $ss->fetch() ?: ['notify_push' => 1, 'notify_sms' => 0, 'language' => 'en'];

  $rc = $p->prepare('SELECT COUNT(*) FROM referrals WHERE referrer_user_id = ?');
  $rc->execute([$uid]);
  $refCount = (int)$rc->fetchColumn();

  $uc = $p->prepare("SELECT COUNT(*) FROM notifications n LEFT JOIN notification_reads nr ON nr.notification_id = n.id AND nr.user_id = ? WHERE n.deleted_at IS NULL AND (n.audience = 'all' OR n.user_id = ?) AND nr.notification_id IS NULL");
  $uc->execute([$uid, $uid]);
  $unread = (int)$uc->fetchColumn();

  $ns = $p->prepare("SELECT n.*, IF(nr.notification_id IS NULL, 0, 1) AS is_read FROM notifications n LEFT JOIN notification_reads nr ON nr.notification_id = n.id AND nr.user_id = ? WHERE n.deleted_at IS NULL AND (n.audience = 'all' OR n.user_id = ?) ORDER BY n.created_at DESC, n.id DESC LIMIT 5");
  $ns->execute([$uid, $uid]);
  $recentNotes = array_map('notification_out', $ns->fetchAll());

  $is = $p->prepare('SELECT i.*, pl.name AS plan_name, pl.icon AS plan_icon, pl.image_url AS plan_image_url FROM investments i JOIN plans pl ON pl.id = i.plan_id WHERE i.user_id = ? ORDER BY i.id DESC LIMIT 10');
  $is->execute([$uid]);
  $investments = array_map('investment_out', $is->fetchAll());

  $invSum = $p->prepare('SELECT COALESCE(SUM(amount_paise), 0) FROM investments WHERE user_id = ?');
  $invSum->execute([$uid]);
  $totalInvested = paise_to_inr((int)$invSum->fetchColumn());

  $recentTx = array_map('tx_out', fetch_user_wallet_transactions($p, $uid, 5));

  $plans = array_map('plan_out', $p->query(PLAN_SELECT_JOIN_REF . " WHERE p.status = 'active' AND p.deleted_at IS NULL ORDER BY p.sort_order ASC, p.id ASC")->fetchAll());
  $referralIncome = referral_income_breakdown($p, $uid);
  $todayIncome = paise_to_inr(user_today_income_paise($p, $uid, time()));
  $hasDeposited = user_has_confirmed_deposit($p, $uid, $wallet);

  ok([
    'user' => user_out($u),
    'wallet' => wallet_out($wallet),
    'totalInvested' => $totalInvested,
    'todayIncome' => $todayIncome,
    'teamIncome' => $referralIncome['teamIncome'],
    'investments' => $investments,
    'recentTransactions' => $recentTx,
    'profile' => [
      'displayName' => $prof['display_name'] ?? $u['full_name'],
      'city' => $prof['city'] ?? '',
      'avatarUrl' => $prof['avatar_url'] ?? '',
    ],
    'settings' => [
      'notifyPush' => (bool)$sett['notify_push'],
      'notifySms' => (bool)$sett['notify_sms'],
      'language' => $sett['language'],
    ],
    'inviteCode' => user_invite_code($uid, $u['public_id']),
    'referralCount' => $refCount,
    'unreadNotifications' => $unread,
    'plans' => $plans,
    'recentNotifications' => $recentNotes,
    'joiningBonusEligible' => joining_bonus_eligible($p, $uid),
    'hasDeposited' => $hasDeposited,
    'communityGroupUrl' => community_group_url_for_deposit_status($hasDeposited),
  ]);
}

function user_profile_update(): never {
  $u = require_user();
  $uid = (int)$u['id'];
  $b = body();
  $v = new V($b);
  $name = $v->str('name', 2, 60, RE_NAME, 'Enter your full name (letters only)');
  $display = $v->optStr('displayName', 80, null, 'Display name must be under 80 characters');
  $city = $v->optStr('city', 80, null, 'City must be under 80 characters');
  $newPw = $v->optStr('newPassword', 72, null, 'Password must be 6–72 characters');
  if ($newPw !== null && mb_strlen($newPw) < 6) $v->error('newPassword', 'Password must be at least 6 characters');
  $v->done();

  if ($newPw !== null) {
    $cur = is_string($b['currentPassword'] ?? null) ? $b['currentPassword'] : '';
    $hs = db()->prepare('SELECT password_hash FROM users WHERE id = ?');
    $hs->execute([$uid]);
    $hash = (string)$hs->fetchColumn();
    if ($cur === '' || !password_verify($cur, $hash)) fail(422, 'validation', 'Current password is incorrect', ['currentPassword' => 'Current password is incorrect']);
  }

  tx(function (PDO $p) use ($uid, $name, $display, $city, $newPw) {
    if ($newPw !== null) {
      $p->prepare('UPDATE users SET full_name = ?, password_hash = ? WHERE id = ?')->execute([$name, password_hash($newPw, PASSWORD_DEFAULT), $uid]);
    } else {
      $p->prepare('UPDATE users SET full_name = ? WHERE id = ?')->execute([$name, $uid]);
    }
    $p->prepare('INSERT INTO user_profiles (user_id, display_name, city) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE display_name = VALUES(display_name), city = VALUES(city)')
      ->execute([$uid, $display ?? $name, $city]);
  });

  $s = db()->prepare('SELECT id, public_id, full_name, country_code, mobile, status, created_at FROM users WHERE id = ?');
  $s->execute([$uid]);
  ok(['user' => user_out($s->fetch()), 'profile' => ['displayName' => $display ?? $name, 'city' => $city ?? '']]);
}

function user_avatar_upload(): never {
  $u = require_user();
  $img = imgbb_validate_and_upload($_FILES['image'] ?? null, 'avatar.png');
  $url = trim((string)($img['url'] ?? ''));
  if ($url === '' || !preg_match('#^https?://#i', $url) || filter_var($url, FILTER_VALIDATE_URL) === false || strlen($url) > 500) {
    fail(502, 'gateway_error', 'ImgBB returned an invalid avatar URL.');
  }
  db()->prepare('INSERT INTO user_profiles (user_id, display_name, avatar_url) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE avatar_url = VALUES(avatar_url)')
    ->execute([(int)$u['id'], (string)$u['full_name'], $url]);
  ok(['avatarUrl' => $url, 'image' => $img]);
}

function user_avatar_delete(): never {
  $u = require_user();
  db()->prepare('UPDATE user_profiles SET avatar_url = NULL WHERE user_id = ?')
    ->execute([(int)$u['id']]);
  ok(['avatarUrl' => '']);
}

function user_settings_get(): never {
  $u = require_user();
  $s = db()->prepare('SELECT notify_push, notify_sms, language FROM user_settings WHERE user_id = ?');
  $s->execute([(int)$u['id']]);
  $r = $s->fetch() ?: ['notify_push' => 1, 'notify_sms' => 0, 'language' => 'en'];
  ok(['settings' => ['notifyPush' => (bool)$r['notify_push'], 'notifySms' => (bool)$r['notify_sms'], 'language' => $r['language']]]);
}

function user_settings_update(): never {
  $u = require_user();
  $b = body();
  $v = new V($b);
  $lang = isset($b['language']) ? $v->oneOf('language', ['en', 'hi']) : 'en';
  $v->done();
  $push = ($b['notifyPush'] ?? true) ? 1 : 0;
  $sms = ($b['notifySms'] ?? false) ? 1 : 0;
  db()->prepare('INSERT INTO user_settings (user_id, notify_push, notify_sms, language) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE notify_push = VALUES(notify_push), notify_sms = VALUES(notify_sms), language = VALUES(language)')
    ->execute([(int)$u['id'], $push, $sms, $lang]);
  ok(['settings' => ['notifyPush' => (bool)$push, 'notifySms' => (bool)$sms, 'language' => $lang]]);
}

function user_referrals(): never {
  $u = require_user();
  $uid = (int)$u['id'];
  $p = db();
  $inviteCode = user_invite_code($uid, $u['public_id']);

  $by = $p->prepare('SELECT ic.code, ru.full_name AS referrer_name FROM referrals r JOIN invitation_codes ic ON ic.id = r.invitation_code_id LEFT JOIN users ru ON ru.id = r.referrer_user_id WHERE r.referred_user_id = ?');
  $by->execute([$uid]);
  $invRow = $by->fetch();

  $downline = referral_downline($p, $uid);
  $list = $downline['members']['B'];
  $bonusPaise = (int)round(array_sum(array_column($list, 'reward')) * 100);
  $income = referral_income_breakdown($p, $uid, $bonusPaise);
  $counts = ['B' => 0, 'C' => 0, 'D' => 0];
  foreach (['B', 'C', 'D'] as $lv) $counts[$lv] = $downline['stats'][$lv]['total'];
  $planRefDash = plan_referral_user_dashboard($p, $uid);

  ok([
    'inviteCode' => $inviteCode,
    'commissionEarned' => paise_to_inr($income['commissionPaise']),
    'commissionByLevel' => array_map('paise_to_inr', $income['levels']),
    'membersByLevel' => $counts,
    'downline' => $downline,
    'teamIncome' => $income['teamIncome'],
    'invitedBy' => $invRow ? ['code' => $invRow['code'], 'name' => $invRow['referrer_name'] ?? 'Fruitgo'] : null,
    'bonusEarned' => paise_to_inr($bonusPaise),
    'referrals' => $list,
    'planReferralSummary' => $planRefDash['summary'],
    'planReferrals' => $planRefDash['planReferrals'],
  ]);
}

function user_notifications(): never {
  $u = require_user();
  $uid = (int)$u['id'];
  $s = db()->prepare("SELECT n.*, IF(nr.notification_id IS NULL, 0, 1) AS is_read FROM notifications n LEFT JOIN notification_reads nr ON nr.notification_id = n.id AND nr.user_id = ? WHERE n.deleted_at IS NULL AND (n.audience = 'all' OR n.user_id = ?) ORDER BY n.created_at DESC, n.id DESC LIMIT 100");
  $s->execute([$uid, $uid]);
  ok(['notifications' => array_map('notification_out', $s->fetchAll())]);
}

function user_notification_read(string $id): never {
  $u = require_user();
  $uid = (int)$u['id'];
  if (!ctype_digit($id)) fail(404, 'not_found', 'Notification not found');
  $nid = (int)$id;
  $s = db()->prepare("SELECT id FROM notifications WHERE id = ? AND deleted_at IS NULL AND (audience = 'all' OR user_id = ?)");
  $s->execute([$nid, $uid]);
  if (!$s->fetch()) fail(404, 'not_found', 'Notification not found');
  db()->prepare('INSERT IGNORE INTO notification_reads (notification_id, user_id) VALUES (?, ?)')->execute([$nid, $uid]);
  ok(['read' => true]);
}

function user_notifications_read_all(): never {
  $u = require_user();
  $uid = (int)$u['id'];
  db()->prepare("INSERT IGNORE INTO notification_reads (notification_id, user_id) SELECT n.id, ? FROM notifications n WHERE n.deleted_at IS NULL AND (n.audience = 'all' OR n.user_id = ?)")->execute([$uid, $uid]);
  ok(['readAll' => true]);
}

function user_support(): never {
  header('Cache-Control: no-store');
  ok(public_support_channels());
}

