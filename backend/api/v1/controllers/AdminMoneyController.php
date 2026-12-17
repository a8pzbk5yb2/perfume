<?php
declare(strict_types=1);
/** Admin real-money endpoints: deposits, MXPay withdrawal approvals/rejections, investments, transactions, gift codes. */
require_once dirname(__DIR__) . '/services/analytics.php';
require_once dirname(__DIR__) . '/services/deposits.php';

function admin_deposits_list(): never {
  require_admin('viewer');
  $q = is_string($_GET['q'] ?? null) ? trim($_GET['q']) : '';
  $status = is_string($_GET['status'] ?? null) ? $_GET['status'] : 'all';
  $where = ['1=1'];
  $params = [];
  if (in_array($status, ['pending', 'success', 'failed'], true)) { $where[] = 'd.status = ?'; $params[] = $status; }
  if ($q !== '') {
    $like = like_esc($q);
    $where[] = '(d.order_id LIKE ? OR u.full_name LIKE ? OR u.public_id LIKE ? OR COALESCE(d.platform_id,"") LIKE ?)';
    array_push($params, $like, $like, $like, $like);
  }
  $wSql = implode(' AND ', $where);
  $p = db();
  $s = $p->prepare("SELECT d.*, u.public_id AS user_public_id, u.full_name AS user_name FROM deposits d JOIN users u ON u.id = d.user_id WHERE $wSql ORDER BY d.id DESC LIMIT 200");
  $s->execute($params);
  $items = array_map(fn($d) => deposit_out($d, true) + ['userId' => $d['user_public_id'], 'userName' => $d['user_name']], $s->fetchAll());
  $counts = ['pending' => 0, 'success' => 0, 'failed' => 0];
  foreach ($p->query('SELECT status, COUNT(*) AS c FROM deposits GROUP BY status')->fetchAll() as $r) {
    $counts[$r['status']] = (int)$r['c'];
  }
  ok(['items' => $items, 'counts' => $counts]);
}

function admin_deposit_fail(string $orderId): never {
  $a = require_admin('admin');
  $v = new V(body());
  $note = $v->optStr('note', 255, null, 'Note must be at most 255 characters');
  $v->done();
  $dep = tx(function (PDO $p) use ($orderId, $a, $note) {
    $updated = deposit_mark_failed($p, $orderId, $note, (int)$a['id']);
    admin_log($a, 'deposit_failed', 'deposit', $orderId, [
      'amount' => paise_to_inr((int)$updated['amount_paise']),
      'reason' => $note ?? 'Marked failed by admin',
    ]);
    return $updated;
  });
  $u = db()->prepare('SELECT public_id, full_name FROM users WHERE id = ? LIMIT 1');
  $u->execute([(int)$dep['user_id']]);
  $user = $u->fetch() ?: ['public_id' => '', 'full_name' => ''];
  ok(['deposit' => deposit_out($dep, true) + ['userId' => $user['public_id'], 'userName' => $user['full_name']]]);
}

function admin_withdrawals_list(): never { admin_withdrawal_dashboard(); }
function admin_withdrawal_approve(string $orderId): never {
  $a = require_admin('admin');
  ok(['withdrawal'=>withdrawal_out(withdrawal_approve($orderId,$a), true)]);
}
function admin_withdrawal_reject(string $orderId): never {
  $a = require_admin('admin');
  $v = new V(body());
  $note = $v->str('note',3,255,null,'Enter a rejection reason (3–255 characters)');
  $v->done();
  tx(function(PDO $p) use($orderId,$a,$note) {
    $w = withdrawal_row($p,$orderId,true);
    if ($w['status']!=='PENDING_ADMIN_APPROVAL') fail(409,'invalid_state','Only requests pending approval can be rejected');
    $p->prepare('UPDATE withdrawals SET reviewed_by_admin_id=?,reviewed_at=UTC_TIMESTAMP() WHERE id=?')->execute([(int)$a['id'],(int)$w['id']]);
    withdrawal_settle($p,$w,'REJECTED',$note,null,(int)$a['id']);
    admin_log($a,'withdrawal_rejected','withdrawal',$orderId,['reason'=>$note]);
  });
  ok(['withdrawal'=>withdrawal_out(withdrawal_row(db(),$orderId), true)]);
}

function admin_investments_list(): never {
  require_admin('viewer');
  $q = is_string($_GET['q'] ?? null) ? trim($_GET['q']) : '';
  $status = is_string($_GET['status'] ?? null) ? $_GET['status'] : 'all';
  $planName = is_string($_GET['plan'] ?? null) ? trim($_GET['plan']) : 'all';
  $from = is_string($_GET['from'] ?? null) && preg_match('/^\d{4}-\d{2}-\d{2}$/', $_GET['from']) ? $_GET['from'] : '';
  $to = is_string($_GET['to'] ?? null) && preg_match('/^\d{4}-\d{2}-\d{2}$/', $_GET['to']) ? $_GET['to'] : '';

  $where = ['1=1'];
  $params = [];
  if (in_array($status, ['active', 'completed'], true)) { $where[] = 'i.status = ?'; $params[] = $status; }
  if ($planName !== '' && $planName !== 'all') { $where[] = 'pl.name = ?'; $params[] = $planName; }
  if ($q !== '') {
    $like = like_esc($q);
    $where[] = '(i.public_id LIKE ? OR u.full_name LIKE ? OR u.public_id LIKE ?)';
    array_push($params, $like, $like, $like);
  }
  if ($from !== '') { $where[] = 'i.started_at >= ?'; $params[] = "$from 00:00:00"; }
  if ($to !== '') { $where[] = 'i.started_at <= ?'; $params[] = "$to 23:59:59"; }

  $p = db();
  $s = $p->prepare('SELECT i.*, pl.name AS plan_name, u.public_id AS user_public_id, u.full_name AS user_name FROM investments i JOIN plans pl ON pl.id = i.plan_id JOIN users u ON u.id = i.user_id WHERE ' . implode(' AND ', $where) . ' ORDER BY i.id DESC LIMIT 200');
  $s->execute($params);
  $items = array_map(fn($r) => investment_out($r) + ['userId' => $r['user_public_id'], 'userName' => $r['user_name']], $s->fetchAll());

  $counts = ['active' => 0, 'completed' => 0, 'totalAmount' => 0];
  $sumPaise = 0;
  foreach ($p->query('SELECT status, COUNT(*) AS c, COALESCE(SUM(amount_paise),0) AS amt FROM investments GROUP BY status')->fetchAll() as $r) {
    $counts[$r['status']] = (int)$r['c'];
    $sumPaise += (int)$r['amt'];
  }
  $counts['totalAmount'] = paise_to_inr($sumPaise);

  $dist = array_map(fn($r) => ['name' => $r['name'], 'value' => (int)$r['c']],
    $p->query('SELECT pl.name, COUNT(*) AS c FROM investments i JOIN plans pl ON pl.id = i.plan_id GROUP BY pl.id ORDER BY c DESC')->fetchAll());
  $series = admin_investments_series($p);

  ok([
    'items' => $items,
    'counts' => $counts,
    'distribution' => $dist,
    'daily' => $series['daily'],
    'monthly' => $series['monthly'],
  ]);
}

function admin_investment_update(string $publicId): never {
  $a = require_admin('admin');
  $v = new V(body());
  $status = $v->oneOf('status', ['active', 'completed']);
  $v->done();
  $s = db()->prepare('UPDATE investments SET status = ? WHERE public_id = ?');
  $s->execute([$status, $publicId]);
  if ($s->rowCount() === 0) fail(404, 'not_found', 'Investment not found');
  admin_log($a, 'investment_status', 'investment', $publicId, ['status' => $status]);
  ok(['status' => $status]);
}

function admin_transactions_list(): never {
  require_admin('viewer');
  $q = is_string($_GET['q'] ?? null) ? trim($_GET['q']) : '';
  $type = is_string($_GET['type'] ?? null) ? strtolower(trim($_GET['type'])) : 'all';
  $status = is_string($_GET['status'] ?? null) ? $_GET['status'] : 'all';
  $from = is_string($_GET['from'] ?? null) && preg_match('/^\d{4}-\d{2}-\d{2}$/', $_GET['from']) ? $_GET['from'] : '';
  $to = is_string($_GET['to'] ?? null) && preg_match('/^\d{4}-\d{2}-\d{2}$/', $_GET['to']) ? $_GET['to'] : '';

  $where = ['1=1'];
  $params = [];
  $allowed = ['deposit', 'withdrawal', 'investment', 'earning', 'task', 'referral', 'refund', 'admin_adjust', 'joining_bonus', 'gift_code'];
  if (in_array($type, $allowed, true)) { $where[] = 't.type = ?'; $params[] = $type; }
  if (in_array($status, ['success', 'pending', 'failed'], true)) { $where[] = 't.status = ?'; $params[] = $status; }
  if ($q !== '') {
    $like = like_esc($q);
    $where[] = '(t.tx_ref LIKE ? OR COALESCE(t.ref_id,"") LIKE ? OR u.full_name LIKE ? OR u.public_id LIKE ?)';
    array_push($params, $like, $like, $like, $like);
  }
  if ($from !== '') { $where[] = 't.created_at >= ?'; $params[] = "$from 00:00:00"; }
  if ($to !== '') { $where[] = 't.created_at <= ?'; $params[] = "$to 23:59:59"; }

  $s = db()->prepare("SELECT t.*, u.public_id AS user_public_id, u.full_name AS user_name, w.status AS withdrawal_status FROM wallet_transactions t JOIN users u ON u.id = t.user_id LEFT JOIN withdrawals w ON t.type = 'withdrawal' AND w.user_id = t.user_id AND w.order_id = t.ref_id WHERE " . implode(' AND ', $where) . ' ORDER BY t.id DESC LIMIT 200');
  $s->execute($params);
  $items = array_map(fn($r) => tx_out($r, true) + ['userId' => $r['user_public_id'], 'userName' => $r['user_name']], $s->fetchAll());
  ok(['items' => $items]);
}

function gift_code_out(array $g): array {
  return [
    'id' => (string)$g['public_id'],
    'code' => (string)$g['code'],
    'title' => (string)$g['title'],
    'reward' => paise_to_inr((int)$g['reward_paise']),
    'maxUses' => $g['max_uses'] !== null ? (int)$g['max_uses'] : null,
    'uses' => (int)$g['uses'],
    'expiresAt' => iso_utc($g['expires_at'] ?? null),
    'status' => (string)$g['status'],
    'createdAt' => iso_utc($g['created_at'] ?? null),
  ];
}

function gift_code_input(PDO $p, ?int $excludeId = null): array {
  $b = body();
  $v = new V($b);
  $rawCode = is_string($b['code'] ?? null) ? normalize_gift_code($b['code']) : '';
  if (!preg_match(GIFT_CODE_PATTERN, $rawCode)) {
    $v->error('code', 'Code must be 3–40 letters, numbers, - or _');
  }
  $title = $v->str('title', 2, 160, null, 'Title must be 2–160 characters');
  $reward = $v->int('reward', 1, 100000);
  $maxUses = $v->optInt('maxUses', 1, 1000000);
  $status = isset($b['status']) ? $v->oneOf('status', ['active', 'paused']) : 'active';
  $expRaw = $v->optStr('expiresAt', 40);
  $expiresAt = null;
  if ($expRaw !== null) {
    $ts = strtotime($expRaw);
    if ($ts === false) {
      $v->error('expiresAt', 'Invalid expiry date');
    } else {
      $expiresAt = gmdate('Y-m-d H:i:s', $ts);
    }
  }
  $v->done();

  $dupSql = $excludeId
    ? 'SELECT id FROM gift_codes WHERE code = ? AND id <> ? LIMIT 1'
    : 'SELECT id FROM gift_codes WHERE code = ? LIMIT 1';
  $ds = $p->prepare($dupSql);
  $ds->execute($excludeId ? [$rawCode, $excludeId] : [$rawCode]);
  if ($ds->fetchColumn()) {
    fail(409, 'duplicate_code', 'Gift code already exists', ['code' => 'Gift code already exists']);
  }

  return [
    'code' => $rawCode,
    'title' => $title,
    'reward_paise' => $reward * 100,
    'max_uses' => $maxUses,
    'expires_at' => $expiresAt,
    'status' => $status,
  ];
}

function admin_gift_codes_list(): never {
  require_admin('viewer');
  $rows = db()->query('SELECT * FROM gift_codes ORDER BY id DESC LIMIT 200')->fetchAll();
  ok(['giftCodes' => array_map('gift_code_out', $rows)]);
}

function admin_gift_code_create(): never {
  $a = require_admin('admin');
  $p = db();
  $in = gift_code_input($p);
  $publicId = 'GC_' . bin2hex(random_bytes(8));
  $p->prepare('INSERT INTO gift_codes (public_id, code, title, reward_paise, max_uses, expires_at, status) VALUES (?,?,?,?,?,?,?)')
    ->execute([$publicId, $in['code'], $in['title'], $in['reward_paise'], $in['max_uses'], $in['expires_at'], $in['status']]);
  $s = $p->prepare('SELECT * FROM gift_codes WHERE public_id = ? LIMIT 1');
  $s->execute([$publicId]);
  $row = $s->fetch();
  admin_log($a, 'gift_code_create', 'gift_code', $publicId, ['code' => $in['code'], 'reward' => paise_to_inr($in['reward_paise'])]);
  ok(['giftCode' => gift_code_out($row)], 201);
}

function admin_gift_code_update(string $id): never {
  $a = require_admin('admin');
  $p = db();
  $chk = $p->prepare('SELECT * FROM gift_codes WHERE public_id = ? LIMIT 1');
  $chk->execute([$id]);
  $cur = $chk->fetch();
  if (!$cur) fail(404, 'not_found', 'Gift code not found');

  $in = gift_code_input($p, (int)$cur['id']);
  if ($in['max_uses'] !== null && $in['max_uses'] < (int)$cur['uses']) {
    fail(422, 'validation', 'Max uses cannot be lower than redemptions already claimed', ['maxUses' => 'Must be at least ' . (int)$cur['uses']]);
  }
  $p->prepare('UPDATE gift_codes SET code = ?, title = ?, reward_paise = ?, max_uses = ?, expires_at = ?, status = ? WHERE id = ?')
    ->execute([$in['code'], $in['title'], $in['reward_paise'], $in['max_uses'], $in['expires_at'], $in['status'], (int)$cur['id']]);
  $s = $p->prepare('SELECT * FROM gift_codes WHERE id = ? LIMIT 1');
  $s->execute([(int)$cur['id']]);
  $row = $s->fetch();
  admin_log($a, 'gift_code_update', 'gift_code', $id, ['code' => $in['code'], 'status' => $in['status']]);
  ok(['giftCode' => gift_code_out($row)]);
}

function admin_gift_code_delete(string $id): never {
  $a = require_admin('admin');
  $s = db()->prepare('DELETE FROM gift_codes WHERE public_id = ?');
  $s->execute([$id]);
  if ($s->rowCount() === 0) fail(404, 'not_found', 'Gift code not found');
  admin_log($a, 'gift_code_delete', 'gift_code', $id);
  ok(['deleted' => true]);
}

