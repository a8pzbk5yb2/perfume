<?php
declare(strict_types=1);
/** Phase 6: Admin overview, reports, activity logs, and platform settings. */
require_once dirname(__DIR__) . '/services/analytics.php';

function admin_overview(): never {
  require_admin('viewer');
  $p = db();
  $counts = ['total' => 0, 'active' => 0, 'inactive' => 0, 'blocked' => 0];
  foreach ($p->query('SELECT status, COUNT(*) AS c FROM users WHERE deleted_at IS NULL GROUP BY status')->fetchAll() as $r) {
    $counts[$r['status']] = (int)$r['c'];
    $counts['total'] += (int)$r['c'];
  }
  $referrals = (int)$p->query('SELECT COUNT(*) FROM referrals')->fetchColumn();
  $plans = (int)$p->query("SELECT COUNT(*) FROM plans WHERE status = 'active' AND deleted_at IS NULL")->fetchColumn();
  $totalDeposited = paise_to_inr((int)$p->query("SELECT COALESCE(SUM(amount_paise), 0) FROM deposits WHERE status = 'success'")->fetchColumn());
  $totalWithdrawn = paise_to_inr((int)$p->query("SELECT COALESCE(SUM(net_paise), 0) FROM withdrawals WHERE status = 'SUCCESS'")->fetchColumn());
  $activeInvestments = (int)$p->query("SELECT COUNT(*) FROM investments WHERE status = 'active'")->fetchColumn();
  $pendingWithdrawals = (int)$p->query("SELECT COUNT(*) FROM withdrawals WHERE status = 'PENDING_ADMIN_APPROVAL'")->fetchColumn();

  $recentUsers = array_map(fn($u) => [
    'id' => $u['public_id'],
    'name' => $u['full_name'],
    'mobile' => $u['mobile'],
    'status' => $u['status'],
    'joined' => iso_utc($u['created_at']),
  ], $p->query('SELECT public_id, full_name, mobile, status, created_at FROM users WHERE deleted_at IS NULL ORDER BY id DESC LIMIT 5')->fetchAll());

  $recentLogs = array_map(fn($l) => [
    'id' => (string)$l['id'],
    'admin' => $l['username'] ?? 'system',
    'action' => $l['action'],
    'targetType' => $l['target_type'],
    'targetId' => $l['target_id'],
    'date' => iso_utc($l['created_at']),
  ], $p->query('SELECT l.*, a.username FROM admin_activity_logs l LEFT JOIN admin_users a ON a.id = l.admin_id ORDER BY l.id DESC LIMIT 8')->fetchAll());

  $recentTransactions = array_map(fn($t) => tx_out($t, true) + ['userId' => $t['user_public_id'], 'userName' => $t['user_name']],
    $p->query("SELECT t.*, u.public_id AS user_public_id, u.full_name AS user_name, w.status AS withdrawal_status FROM wallet_transactions t JOIN users u ON u.id = t.user_id LEFT JOIN withdrawals w ON t.type = 'withdrawal' AND w.user_id = t.user_id AND w.order_id = t.ref_id ORDER BY t.id DESC LIMIT 5")->fetchAll());

  $pendingRequests = array_map(fn($w) => withdrawal_out($w, true) + ['userId' => $w['user_public_id'], 'userName' => $w['user_name']],
    $p->query("SELECT w.*, u.public_id AS user_public_id, u.full_name AS user_name FROM withdrawals w JOIN users u ON u.id = w.user_id WHERE w.status = 'PENDING_ADMIN_APPROVAL' ORDER BY w.id DESC LIMIT 5")->fetchAll());

  $series = admin_overview_daily_series($p);
  $revenueSeries = $series['revenueSeries'];
  $userGrowthSeries = $series['userGrowthSeries'];

  ok([
    'users' => $counts,
    'referrals' => $referrals,
    'activePlans' => $plans,
    'totalDeposited' => $totalDeposited,
    'totalWithdrawn' => $totalWithdrawn,
    'activeInvestments' => $activeInvestments,
    'pendingWithdrawals' => $pendingWithdrawals,
    'withdrawalStatistics' => withdrawal_stats($p),
    'recentUsers' => $recentUsers,
    'recentLogs' => $recentLogs,
    'recentTransactions' => $recentTransactions,
    'pendingRequests' => $pendingRequests,
    'revenueSeries' => $revenueSeries,
    'userGrowthSeries' => $userGrowthSeries,
  ]);
}

function admin_reports(): never {
  require_admin('viewer');
  $allowed = ['Users', 'Referrals', 'Deposits', 'Withdrawals', 'Investments', 'Transactions'];
  $kind = in_array($_GET['kind'] ?? 'Users', $allowed, true) ? (string)$_GET['kind'] : 'Users';
  $from = is_string($_GET['from'] ?? null) && preg_match('/^\d{4}-\d{2}-\d{2}$/', $_GET['from']) ? $_GET['from'] : '';
  $to = is_string($_GET['to'] ?? null) && preg_match('/^\d{4}-\d{2}-\d{2}$/', $_GET['to']) ? $_GET['to'] : '';

  $p = db();
  $utcBounds = analytics_ist_date_range_utc($from, $to);
  $dateWhere = function (string $col) use ($utcBounds): array {
    $w = ['1=1']; $pr = [];
    if ($utcBounds['fromUtc'] !== null) { $w[] = "$col >= ?"; $pr[] = $utcBounds['fromUtc']; }
    if ($utcBounds['toUtc'] !== null) { $w[] = "$col <= ?"; $pr[] = $utcBounds['toUtc']; }
    return [implode(' AND ', $w), $pr];
  };

  if ($kind === 'Users') {
    [$dw, $params] = $dateWhere('created_at');
    $s = $p->prepare("SELECT public_id, full_name, created_at FROM users WHERE deleted_at IS NULL AND $dw ORDER BY created_at ASC LIMIT 1000");
    $s->execute($params);
    $rows = array_map(fn($r) => ['date' => iso_utc($r['created_at']), 'label' => "{$r['full_name']} ({$r['public_id']})", 'amount' => 1], $s->fetchAll());
  } elseif ($kind === 'Referrals') {
    [$dw, $params] = $dateWhere('r.created_at');
    $s = $p->prepare("SELECT u.full_name, ic.code, r.created_at FROM referrals r JOIN users u ON u.id = r.referred_user_id JOIN invitation_codes ic ON ic.id = r.invitation_code_id WHERE u.deleted_at IS NULL AND $dw ORDER BY r.created_at ASC LIMIT 1000");
    $s->execute($params);
    $rows = array_map(fn($r) => ['date' => iso_utc($r['created_at']), 'label' => "{$r['full_name']} via {$r['code']}", 'amount' => 1], $s->fetchAll());
  } elseif ($kind === 'Deposits') {
    [$dw, $params] = $dateWhere('d.created_at');
    $s = $p->prepare("SELECT d.order_id, d.amount_paise, d.status, d.created_at, u.full_name FROM deposits d JOIN users u ON u.id = d.user_id WHERE $dw ORDER BY d.created_at ASC LIMIT 1000");
    $s->execute($params);
    $rows = array_map(fn($r) => ['date' => iso_utc($r['created_at']), 'label' => "{$r['order_id']} · {$r['full_name']} ({$r['status']})", 'amount' => paise_to_inr((int)$r['amount_paise'])], $s->fetchAll());
  } elseif ($kind === 'Withdrawals') {
    [$dw, $params] = $dateWhere('w.created_at');
    $s = $p->prepare("SELECT w.order_id, w.amount_paise, w.status, w.created_at, u.full_name FROM withdrawals w JOIN users u ON u.id = w.user_id WHERE $dw ORDER BY w.created_at ASC LIMIT 1000");
    $s->execute($params);
    $rows = array_map(fn($r) => ['date' => iso_utc($r['created_at']), 'label' => "{$r['order_id']} · {$r['full_name']} ({$r['status']})", 'amount' => paise_to_inr((int)$r['amount_paise'])], $s->fetchAll());
  } elseif ($kind === 'Investments') {
    [$dw, $params] = $dateWhere('i.started_at');
    $s = $p->prepare("SELECT i.public_id, i.amount_paise, i.status, i.started_at, pl.name AS plan_name FROM investments i JOIN plans pl ON pl.id = i.plan_id WHERE $dw ORDER BY i.started_at ASC LIMIT 1000");
    $s->execute($params);
    $rows = array_map(fn($r) => ['date' => iso_utc($r['started_at']), 'label' => "{$r['public_id']} · {$r['plan_name']} ({$r['status']})", 'amount' => paise_to_inr((int)$r['amount_paise'])], $s->fetchAll());
  } else {
    [$dw, $params] = $dateWhere('t.created_at');
    $s = $p->prepare("SELECT t.tx_ref, t.type, t.amount_paise, t.created_at FROM wallet_transactions t WHERE $dw ORDER BY t.created_at ASC LIMIT 1000");
    $s->execute($params);
    $rows = array_map(fn($r) => ['date' => iso_utc($r['created_at']), 'label' => "{$r['tx_ref']} {$r['type']}", 'amount' => paise_to_inr((int)$r['amount_paise'])], $s->fetchAll());
  }

  $byMonthMap = [];
  foreach ($rows as $r) {
    $m = analytics_iso_to_ist_month((string)$r['date']);
    $byMonthMap[$m] = round(($byMonthMap[$m] ?? 0) + $r['amount'], 2);
  }
  ksort($byMonthMap);
  $byMonth = [];
  foreach ($byMonthMap as $m => $v) $byMonth[] = ['m' => $m, 'v' => $v];

  ok(['kind' => $kind, 'records' => $rows, 'byMonth' => $byMonth]);
}

function admin_activity_logs(): never {
  require_admin('viewer');
  $page = max(1, (int)($_GET['page'] ?? 1));
  $perPage = max(1, min(100, (int)($_GET['perPage'] ?? 20)));
  $offset = ($page - 1) * $perPage;
  $p = db();
  $total = (int)$p->query('SELECT COUNT(*) FROM admin_activity_logs')->fetchColumn();
  $rows = $p->query("SELECT l.id, a.username, l.action, l.target_type, l.target_id, l.details, INET6_NTOA(l.ip) AS ip_str, l.created_at
    FROM admin_activity_logs l LEFT JOIN admin_users a ON a.id = l.admin_id
    ORDER BY l.id DESC LIMIT $perPage OFFSET $offset")->fetchAll();
  $items = array_map(fn($l) => [
    'id' => (string)$l['id'],
    'admin' => $l['username'] ?? 'system',
    'action' => $l['action'],
    'targetType' => $l['target_type'],
    'targetId' => $l['target_id'],
    'details' => $l['details'] ? json_decode($l['details'], true) : null,
    'ip' => $l['ip_str'] ?? '—',
    'date' => iso_utc($l['created_at']),
  ], $rows);
  ok(['items' => $items, 'total' => $total, 'page' => $page, 'perPage' => $perPage]);
}

function admin_settings_get(): never {
  $a = require_admin('viewer');
  $payload = platform_settings_response_payload();
  if (ADMIN_ROLE_RANK[$a['role']] < ADMIN_ROLE_RANK['admin']) {
    unset($payload['secrets']);
  }
  ok($payload);
}

function admin_settings_update(): never {
  $a = require_admin('admin');
  $b = body();
  $generalText = ['site_name', 'logo_text', 'support_contact', 'website_url', 'policy_version'];
  $v = new V($b);
  $updates = [];
  $plainSecrets = [];

  foreach (['registration_open', 'maintenance_mode'] as $k) {
    if (!array_key_exists($k, $b)) continue;
    $updates[$k] = ($b[$k] === '1' || $b[$k] === true || $b[$k] === 1) ? '1' : '0';
  }
  foreach ($generalText as $k) {
    if (array_key_exists($k, $b)) $updates[$k] = $v->str($k, 1, 200, null, "Invalid $k");
  }
  if (array_key_exists('mxpay_chid', $b)) {
    $updates['mxpay_chid'] = $v->str('mxpay_chid', 1, 120, '/^(?!CHANGE_ME$).+$/', 'Enter a valid Channel ID (chid)');
  }
  if (array_key_exists('mxpay_base_url', $b)) {
    $updates['mxpay_base_url'] = rtrim($v->str('mxpay_base_url', 8, 200, '#^https?://#i', 'Gateway URL must start with http:// or https://'), '/');
  }
  if (array_key_exists('sms_provider', $b)) {
    $updates['sms_provider'] = $v->oneOf('sms_provider', ['log', 'blacksms']);
  }
  $clearKeys = [];
  if (array_key_exists('support_whatsapp', $b)) {
    $rawWa = is_string($b['support_whatsapp']) ? $b['support_whatsapp'] : '';
    $wa = validate_support_whatsapp($rawWa);
    if (!$wa['ok']) $v->error('support_whatsapp', (string)$wa['error']);
    elseif ($wa['value'] === null) $clearKeys[] = 'support_whatsapp';
    else $updates['support_whatsapp'] = $wa['value'];
  }
  if (array_key_exists('support_telegram', $b)) {
    $rawTg = is_string($b['support_telegram']) ? $b['support_telegram'] : '';
    $tg = validate_support_telegram($rawTg);
    if (!$tg['ok']) $v->error('support_telegram', (string)$tg['error']);
    elseif ($tg['value'] === null) $clearKeys[] = 'support_telegram';
    else $updates['support_telegram'] = $tg['value'];
  }
  if (array_key_exists('pdf_url', $b)) {
    $rawPdf = is_string($b['pdf_url']) ? $b['pdf_url'] : '';
    $pdf = validate_pdf_url($rawPdf);
    if (!$pdf['ok']) $v->error('pdf_url', (string)$pdf['error']);
    elseif ($pdf['value'] === null) $clearKeys[] = 'pdf_url';
    else $updates['pdf_url'] = $pdf['value'];
  }
  if (array_key_exists('whatsapp_group_url', $b)) {
    $rawGroup = is_string($b['whatsapp_group_url']) ? $b['whatsapp_group_url'] : '';
    $grp = validate_whatsapp_group_url($rawGroup);
    if (!$grp['ok']) $v->error('whatsapp_group_url', (string)$grp['error']);
    elseif ($grp['value'] === null) $clearKeys[] = 'whatsapp_group_url';
    else $updates['whatsapp_group_url'] = $grp['value'];
  }
  if (array_key_exists('sms_sender_id', $b)) {
    $sid = $v->optStr('sms_sender_id', 64, '/^[A-Za-z0-9_-]+$/', 'Sender ID can use letters, numbers, - and _');
    if ($sid === null) $clearKeys[] = 'sms_sender_id';
    else $updates['sms_sender_id'] = $sid;
  }
  if (array_key_exists('sms_route', $b)) {
    $rawRoute = is_string($b['sms_route']) && ctype_digit(trim($b['sms_route'])) ? (int)trim($b['sms_route']) : $b['sms_route'];
    if (!is_int($rawRoute) || $rawRoute < 1 || $rawRoute > 99) {
      $v->error('sms_route', 'SMS route must be a number from 1 to 99');
    } else {
      $updates['sms_route'] = (string)$rawRoute;
    }
  }

  foreach (array_keys(PLATFORM_SECRET_SPECS) as $sk) {
    if (!array_key_exists($sk, $b)) continue;
    $raw = $b[$sk];
    if ($raw === null || (is_string($raw) && trim($raw) === '')) continue;
    $plainSecrets[$sk] = $v->str($sk, 8, 400, '/^(?!CHANGE_ME(?:_RANDOM_HEX)?$).+$/', 'Secret key must be 8 to 400 characters');
  }

  $clearSecrets = [];
  if (array_key_exists('clear_secrets', $b)) {
    if (!is_array($b['clear_secrets'])) {
      $v->error('clear_secrets', 'clear_secrets must be a list');
    } else {
      foreach ($b['clear_secrets'] as $ck) {
        if (!is_string($ck) || !array_key_exists($ck, PLATFORM_SECRET_SPECS)) {
          $v->error('clear_secrets', 'Unknown secret key in clear_secrets');
          break;
        }
        if (!array_key_exists($ck, $plainSecrets)) $clearSecrets[] = $ck;
      }
      $clearSecrets = array_values(array_unique($clearSecrets));
    }
  }

  $existing = platform_settings_raw_map();
  $effectiveProvider = $updates['sms_provider'] ?? platform_setting_resolved('sms_provider', $existing);
  if ($effectiveProvider === 'blacksms') {
    $hasSmsKey = isset($plainSecrets['sms_api_key'])
      || (!in_array('sms_api_key', $clearSecrets, true) && platform_secret_resolved('sms_api_key', $existing)['configured'])
      || (in_array('sms_api_key', $clearSecrets, true) && platform_config_fallback('sms_api_key') !== '');
    $hasSender = isset($updates['sms_sender_id'])
      || (!in_array('sms_sender_id', $clearKeys, true) && platform_setting_resolved('sms_sender_id', $existing) !== '')
      || (in_array('sms_sender_id', $clearKeys, true) && platform_config_fallback('sms_sender_id') !== '');
    if (!$hasSmsKey) $v->error('sms_api_key', 'Enter BlackSMS API key before enabling BlackSMS');
    if (!$hasSender) $v->error('sms_sender_id', 'Enter BlackSMS Sender ID before enabling BlackSMS');
  }

  $v->done();
  $deleteKeys = array_values(array_unique(array_merge($clearKeys, $clearSecrets)));
  if (!$updates && !$plainSecrets && !$deleteKeys) {
    fail(422, 'validation', 'No valid settings provided');
  }

  foreach ($plainSecrets as $sk => $plain) {
    $updates[$sk] = secret_encrypt($plain, $sk);
  }

  tx(function (PDO $p) use ($updates, $deleteKeys, $a) {
    if ($updates) {
      $st = $p->prepare('INSERT INTO platform_settings (setting_key, setting_value, updated_by_admin_id) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_by_admin_id = VALUES(updated_by_admin_id)');
      foreach ($updates as $k => $val) $st->execute([$k, $val, (int)$a['id']]);
    }
    if ($deleteKeys) {
      $del = $p->prepare('DELETE FROM platform_settings WHERE setting_key = ?');
      foreach ($deleteKeys as $dk) $del->execute([$dk]);
    }
  });
  admin_log($a, 'settings_update', 'platform_settings', null, ['keys' => array_keys($updates), 'cleared' => $deleteKeys]);
  admin_settings_get();
}

