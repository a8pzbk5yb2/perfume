<?php
declare(strict_types=1);
/** Phase 5: Admin plans, invitation codes, referrals, and notifications. */
require_once dirname(__DIR__) . '/services/downline.php';

function plan_input(): array {
  $b = body();
  $v = new V($b);
  $in = [
    'name' => $v->str('name', 2, 60, null, 'Plan name must be 2–60 characters'),
    'icon' => $v->oneOf('icon', ['zap', 'star', 'crown', 'gem']),
    'imageUrl' => $v->optStr('imageUrl', 500, null, 'Image URL must be under 500 characters'),
    'price' => $v->int('price', 1, 10000000),
    'daily' => $v->int('daily', 0, 10000000),
    'duration' => $v->int('duration', 1, 3650),
    'description' => $v->optStr('description', 255, null, 'Description must be under 255 characters') ?? '',
    'status' => isset($b['status']) ? $v->oneOf('status', ['active', 'inactive']) : 'active',
    'sortOrder' => $v->optInt('sortOrder', -1000, 1000) ?? 0,
  ];
  if ($in['imageUrl'] !== null) {
    if (!preg_match('#^https?://#i', $in['imageUrl']) || filter_var($in['imageUrl'], FILTER_VALIDATE_URL) === false) {
      $v->error('imageUrl', 'Enter a valid http:// or https:// image URL');
    }
  }
  $v->done();
  return $in;
}

function admin_plan_image_upload(): never {
  $a = require_admin('admin');
  $img = imgbb_validate_and_upload($_FILES['image'] ?? null, 'plan-image.png');

  $p = db();
  $p->prepare('INSERT INTO uploaded_images (provider, url, display_url, url_viewer, delete_url, width, height, size_bytes, uploaded_by_admin_id) VALUES (?,?,?,?,?,?,?,?,?)')
    ->execute(['imgbb', $img['url'], $img['displayUrl'], $img['viewerUrl'], $img['deleteUrl'], $img['width'], $img['height'], $img['size'], (int)$a['id']]);
  $id = (int)$p->lastInsertId();
  admin_log($a, 'plan_image_upload', 'image', $id, ['url' => $img['url']]);
  ok(['image' => ['id' => (string)$id] + $img], 201);
}

/** Fetches a single non-deleted plan joined with its referral reward config. */
function admin_plan_fetch_joined(PDO $p, int $planId): ?array {
  $s = $p->prepare(
    'SELECT pl.*, prr.enabled AS prr_enabled, prr.reward_1_paise AS prr_reward_1_paise,
            prr.reward_2_paise AS prr_reward_2_paise, prr.reward_3_paise AS prr_reward_3_paise
     FROM plans pl
     LEFT JOIN plan_referral_rewards prr ON prr.plan_id = pl.id
     WHERE pl.id = ? AND pl.deleted_at IS NULL LIMIT 1'
  );
  $s->execute([$planId]);
  $row = $s->fetch();
  return $row ?: null;
}

/** Validates optional referralRewards sub-payload before opening a DB write transaction. */
function admin_plan_referral_input(array $b): ?array {
  if (!array_key_exists('referralRewards', $b) || $b['referralRewards'] === null) return null;
  if (!is_array($b['referralRewards'])) {
    fail(422, 'validation', 'Please fix the highlighted fields', ['referralRewards' => 'Invalid referral reward settings']);
  }
  $val = plan_referral_validate_input($b['referralRewards']);
  if ($val['errors'] !== []) {
    fail(422, 'validation', 'Please fix the highlighted fields', $val['errors']);
  }
  return $b['referralRewards'];
}

function admin_plans_list(): never {
  require_admin('viewer');
  $q = is_string($_GET['q'] ?? null) ? trim($_GET['q']) : '';
  $status = is_string($_GET['status'] ?? null) ? $_GET['status'] : 'all';
  $where = ['pl.deleted_at IS NULL'];
  $params = [];
  if (in_array($status, ['active', 'inactive'], true)) { $where[] = 'pl.status = ?'; $params[] = $status; }
  if ($q !== '') { $where[] = 'pl.name LIKE ?'; $params[] = like_esc($q); }
  $s = db()->prepare(
    'SELECT pl.*, prr.enabled AS prr_enabled, prr.reward_1_paise AS prr_reward_1_paise,
            prr.reward_2_paise AS prr_reward_2_paise, prr.reward_3_paise AS prr_reward_3_paise
     FROM plans pl
     LEFT JOIN plan_referral_rewards prr ON prr.plan_id = pl.id
     WHERE ' . implode(' AND ', $where) . ' ORDER BY pl.sort_order ASC, pl.id ASC'
  );
  $s->execute($params);
  ok(['plans' => array_map('plan_out', $s->fetchAll())]);
}

function admin_plan_create(): never {
  $a = require_admin('admin');
  $b = body();
  $in = plan_input();
  $refInput = admin_plan_referral_input($b);
  $adminId = (int)$a['id'];
  $out = tx(function (PDO $p) use ($in, $refInput, $adminId) {
    $p->prepare('INSERT INTO plans (name, icon, image_url, display_price, display_daily, duration_days, description, status, sort_order) VALUES (?,?,?,?,?,?,?,?,?)')
      ->execute([$in['name'], $in['icon'], $in['imageUrl'], $in['price'], $in['daily'], $in['duration'], $in['description'], $in['status'], $in['sortOrder']]);
    $id = (int)$p->lastInsertId();
    plan_referral_upsert_config($p, $id, $refInput ?? ['enabled' => false, 'reward1' => 0, 'reward2' => 0, 'reward3' => 0], $adminId);
    $row = admin_plan_fetch_joined($p, $id) ?: fail(500, 'server_error', 'Failed to load created plan');
    return plan_out($row);
  });
  admin_log($a, 'plan_create', 'plan', (int)$out['id'], ['name' => $in['name']]);
  ok(['plan' => $out], 201);
}

function admin_plan_update(string $id): never {
  $a = require_admin('admin');
  if (!ctype_digit($id)) fail(404, 'not_found', 'Plan not found');
  $pid = (int)$id;
  $p = db();
  $cur = admin_plan_fetch_joined($p, $pid);
  if (!$cur) fail(404, 'not_found', 'Plan not found');

  $b = body();
  $adminId = (int)$a['id'];
  // Allow status-only toggle or full edit cleanly without disturbing referral config on status toggle
  if (array_keys($b) === ['status']) {
    $v = new V($b);
    $st = $v->oneOf('status', ['active', 'inactive']);
    $v->done();
    $p->prepare('UPDATE plans SET status = ? WHERE id = ?')->execute([$st, $pid]);
    $row = admin_plan_fetch_joined($p, $pid) ?: fail(404, 'not_found', 'Plan not found');
    $out = plan_out($row);
  } else {
    $in = plan_input();
    $refInput = admin_plan_referral_input($b);
    $out = tx(function (PDO $pdo) use ($pid, $in, $refInput, $adminId) {
      $pdo->prepare('UPDATE plans SET name = ?, icon = ?, image_url = ?, display_price = ?, display_daily = ?, duration_days = ?, description = ?, status = ?, sort_order = ? WHERE id = ?')
        ->execute([$in['name'], $in['icon'], $in['imageUrl'], $in['price'], $in['daily'], $in['duration'], $in['description'], $in['status'], $in['sortOrder'], $pid]);
      if ($refInput !== null) {
        plan_referral_upsert_config($pdo, $pid, $refInput, $adminId);
      }
      $row = admin_plan_fetch_joined($pdo, $pid) ?: fail(404, 'not_found', 'Plan not found');
      return plan_out($row);
    });
  }
  admin_log($a, 'plan_update', 'plan', $pid, ['status' => $out['status']]);
  ok(['plan' => $out]);
}

function admin_plan_referral_update(string $id): never {
  $a = require_admin('admin');
  if (!ctype_digit($id)) fail(404, 'not_found', 'Plan not found');
  $pid = (int)$id;
  $p = db();
  $chk = $p->prepare('SELECT id, name FROM plans WHERE id = ? AND deleted_at IS NULL');
  $chk->execute([$pid]);
  $plan = $chk->fetch();
  if (!$plan) fail(404, 'not_found', 'Plan not found');

  $cfg = plan_referral_upsert_config($p, $pid, body(), (int)$a['id']);
  admin_log($a, 'plan_referral_update', 'plan', $pid, $cfg);
  ok(['planReferral' => ['planId' => (string)$pid, 'planName' => (string)$plan['name']] + $cfg]);
}

function admin_plan_delete(string $id): never {
  $a = require_admin('admin');
  if (!ctype_digit($id)) fail(404, 'not_found', 'Plan not found');
  $pid = (int)$id;
  $s = db()->prepare('UPDATE plans SET deleted_at = UTC_TIMESTAMP() WHERE id = ? AND deleted_at IS NULL');
  $s->execute([$pid]);
  if ($s->rowCount() === 0) fail(404, 'not_found', 'Plan not found');
  admin_log($a, 'plan_delete', 'plan', $pid);
  ok(['deleted' => true]);
}

function admin_referrals(): never {
  require_admin('viewer');
  $q = is_string($_GET['q'] ?? null) ? trim($_GET['q']) : '';
  $p = db();

  $codes = array_map(fn($c) => [
    'id' => (string)$c['id'],
    'code' => $c['code'],
    'owner' => $c['owner_name'] ?? 'Fruitgo (system)',
    'ownerId' => $c['owner_public_id'],
    'uses' => (int)$c['uses'],
    'maxUses' => $c['max_uses'] !== null ? (int)$c['max_uses'] : null,
    'status' => $c['status'],
    'expiresAt' => iso_utc($c['expires_at']),
  ], $p->query('SELECT ic.*, u.full_name AS owner_name, u.public_id AS owner_public_id FROM invitation_codes ic LEFT JOIN users u ON u.id = ic.owner_user_id WHERE ic.deleted_at IS NULL ORDER BY ic.uses DESC, ic.id DESC LIMIT 100')->fetchAll());

  $where = ['u.deleted_at IS NULL'];
  $params = [];
  if ($q !== '') {
    $like = like_esc($q);
    $where[] = '(u.full_name LIKE ? OR u.public_id LIKE ? OR ic.code LIKE ?)';
    array_push($params, $like, $like, $like);
  }
  $rs = $p->prepare('SELECT u.public_id, u.full_name, IF(EXISTS(SELECT 1 FROM investments i WHERE i.user_id=u.id AND i.status=\'active\' AND DATE_ADD(i.started_at, INTERVAL i.duration_days DAY)>UTC_TIMESTAMP()),\'active\',\'inactive\') AS status, r.created_at, r.reward_paise, ic.code, ru.full_name AS referrer_name
    FROM referrals r
    JOIN users u ON u.id = r.referred_user_id
    JOIN invitation_codes ic ON ic.id = r.invitation_code_id
    LEFT JOIN users ru ON ru.id = r.referrer_user_id
    WHERE ' . implode(' AND ', $where) . ' ORDER BY r.created_at DESC, r.id DESC LIMIT 200');
  $rs->execute($params);
  $referrals = array_map(fn($r) => [
    'userId' => $r['public_id'],
    'userName' => $r['full_name'],
    'code' => $r['code'],
    'referredBy' => $r['referrer_name'] ?? 'Fruitgo (system)',
    'joined' => iso_utc($r['created_at']),
    'status' => $r['status'],
    'reward' => paise_to_inr((int)$r['reward_paise']),
  ], $rs->fetchAll());

  $totalReferrals = (int)$p->query('SELECT COUNT(*) FROM referrals r JOIN users u ON u.id=r.referred_user_id WHERE u.deleted_at IS NULL')->fetchColumn();
  $activeReferrals = (int)$p->query("SELECT COUNT(*) FROM referrals r JOIN users u ON u.id = r.referred_user_id WHERE u.deleted_at IS NULL AND EXISTS(SELECT 1 FROM investments i WHERE i.user_id=u.id AND i.status='active' AND DATE_ADD(i.started_at, INTERVAL i.duration_days DAY)>UTC_TIMESTAMP())")->fetchColumn();
  $top = array_slice($codes, 0, 8);

  ok([
    'codes' => $codes,
    'referrals' => $referrals,
    'topReferrers' => $top,
    'weekly' => admin_weekly_referrals($p, $q, time()),
    'planReferralRewards' => plan_referral_admin_dashboard($p),
    'stats' => ['total' => $totalReferrals, 'active' => $activeReferrals, 'codes' => count($codes)],
  ]);
}

function admin_invite_create(): never {
  $a = require_admin('admin');
  $b = body();
  $v = new V($b);
  $code = strtoupper($v->str('code', 3, 20, '/^[A-Za-z0-9]+$/', 'Code must be 3–20 letters or numbers'));
  $maxUses = $v->optInt('maxUses', 1, 1000000);
  $v->done();

  $p = db();
  $chk = $p->prepare('SELECT 1 FROM invitation_codes WHERE code = ?'); $chk->execute([$code]);
  if ($chk->fetch()) fail(422, 'validation', 'This code already exists', ['code' => 'This code already exists']);

  $p->prepare('INSERT INTO invitation_codes (code, max_uses, created_by_admin_id) VALUES (?, ?, ?)')->execute([$code, $maxUses, (int)$a['id']]);
  $id = (int)$p->lastInsertId();
  admin_log($a, 'invite_create', 'invitation_code', $id, ['code' => $code]);
  ok(['id' => (string)$id, 'code' => $code, 'maxUses' => $maxUses, 'status' => 'active'], 201);
}

function admin_invite_update(string $id): never {
  $a = require_admin('admin');
  if (!ctype_digit($id)) fail(404, 'not_found', 'Invitation code not found');
  $iid = (int)$id;
  $b = body();
  $v = new V($b);
  $status = $v->oneOf('status', ['active', 'disabled']);
  $v->done();

  $s = db()->prepare('UPDATE invitation_codes SET status = ? WHERE id = ? AND deleted_at IS NULL');
  $s->execute([$status, $iid]);
  if ($s->rowCount() === 0) fail(404, 'not_found', 'Invitation code not found');
  admin_log($a, 'invite_update', 'invitation_code', $iid, ['status' => $status]);
  ok(['status' => $status]);
}

function admin_notifications_list(): never {
  require_admin('viewer');
  $rows = db()->query('SELECT n.*, u.public_id AS target_public_id, u.full_name AS target_name, COUNT(nr.user_id) AS read_count
    FROM notifications n
    LEFT JOIN users u ON u.id = n.user_id
    LEFT JOIN notification_reads nr ON nr.notification_id = n.id
    WHERE n.deleted_at IS NULL
    GROUP BY n.id
    ORDER BY n.created_at DESC, n.id DESC
    LIMIT 100')->fetchAll();

  $items = array_map(fn($n) => [
    'id' => (string)$n['id'],
    'title' => $n['title'],
    'body' => $n['body'],
    'audience' => $n['audience'],
    'targetUser' => $n['target_public_id'] ? ['id' => $n['target_public_id'], 'name' => $n['target_name']] : null,
    'date' => iso_utc($n['created_at']),
    'readCount' => (int)$n['read_count'],
  ], $rows);

  ok(['notifications' => $items]);
}

function admin_notifications_send(): never {
  $a = require_admin('admin');
  $b = body();
  $v = new V($b);
  $title = $v->str('title', 1, 120, null, 'Title is required (max 120 chars)');
  $bodyText = $v->str('body', 1, 1000, null, 'Message is required (max 1000 chars)');
  $audience = $v->oneOf('audience', ['all', 'selected']);
  $v->done();

  $p = db();
  if ($audience === 'all') {
    $p->prepare("INSERT INTO notifications (title, body, audience, user_id, created_by_admin_id) VALUES (?, ?, 'all', NULL, ?)")
      ->execute([$title, $bodyText, (int)$a['id']]);
    admin_log($a, 'notification_send', 'notification', $p->lastInsertId(), ['audience' => 'all']);
    ok(['sent' => 1], 201);
  }

  $pids = is_array($b['userIds'] ?? null) ? array_values(array_unique(array_filter($b['userIds'], 'is_string'))) : [];
  if (!$pids) fail(422, 'validation', 'Select at least one user', ['userIds' => 'Select at least one user']);
  $ph = implode(',', array_fill(0, count($pids), '?'));
  $us = $p->prepare("SELECT id FROM users WHERE public_id IN ($ph) AND deleted_at IS NULL");
  $us->execute($pids);
  $uids = $us->fetchAll(PDO::FETCH_COLUMN);
  if (!$uids) fail(422, 'validation', 'No valid selected users found', ['userIds' => 'No valid selected users found']);

  tx(function (PDO $txp) use ($uids, $title, $bodyText, $a) {
    $ins = $txp->prepare("INSERT INTO notifications (title, body, audience, user_id, created_by_admin_id) VALUES (?, ?, 'user', ?, ?)");
    foreach ($uids as $uid) $ins->execute([$title, $bodyText, (int)$uid, (int)$a['id']]);
  });
  admin_log($a, 'notification_send', 'notification', null, ['audience' => 'selected', 'count' => count($uids)]);
  ok(['sent' => count($uids)], 201);
}

