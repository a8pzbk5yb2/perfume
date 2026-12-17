<?php
declare(strict_types=1);
function admin_missing_commissions(): never {
  require_admin('viewer');
  $p = db(); $users = [];
  $u = $p->prepare('SELECT public_id, full_name, mobile FROM users WHERE id = ?');
  foreach (missing_commissions($p) as $l) {
    $b = $l['beneficiary'];
    if (!isset($users[$b])) { $u->execute([$b]); $r = $u->fetch(); $users[$b] = ['id' => $r['public_id'], 'name' => $r['full_name'], 'mobile' => $r['mobile'], 'total' => 0, 'byLevel' => ['B' => 0, 'C' => 0, 'D' => 0], 'items' => []]; }
    $u->execute([(int)$l['inv']['user_id']]); $s = $u->fetch();
    $users[$b]['total'] += $l['amount']; $users[$b]['byLevel'][$l['level']] += $l['amount'];
    $users[$b]['items'][] = ['from' => $s['full_name'], 'fromId' => $s['public_id'], 'level' => $l['level'], 'days' => count($l['days']), 'amount' => paise_to_inr($l['amount'])];
  }
  $list = array_values(array_map(function ($x) { $x['total'] = paise_to_inr($x['total']); $x['byLevel'] = array_map('paise_to_inr', $x['byLevel']); return $x; }, $users));
  usort($list, fn($a, $b) => $b['total'] <=> $a['total']);
  ok(['users' => $list, 'total' => round(array_sum(array_column($list, 'total')), 2)]);
}
function admin_missing_commissions_credit(): never {
  $a = require_admin('admin');
  $ids = body()['userIds'] ?? [];
  if (!is_array($ids)) fail(422, 'invalid', 'userIds must be a list');
  $total = tx(function (PDO $p) use ($ids, $a) {
    $internal = [];
    if ($ids) {
      $s = $p->prepare('SELECT id FROM users WHERE public_id = ?');
      foreach ($ids as $pid) { if (!is_string($pid)) continue; $s->execute([$pid]); $id = $s->fetchColumn(); if ($id) $internal[] = (int)$id; }
      if (!$internal) fail(404, 'not_found', 'User not found');
    }
    return credit_missing_commissions($p, $internal, (int)$a['id']);
  });
  ok(['credited' => paise_to_inr($total)]);
}
