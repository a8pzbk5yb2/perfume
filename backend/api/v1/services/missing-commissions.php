<?php
declare(strict_types=1);
/** Finds already-paid daily earnings whose B/C/D upline commission rows are missing (e.g. earned before the feature existed). */
function missing_commissions(PDO $p, bool $lock = false): array {
  $invs = $p->query('SELECT i.* FROM investments i JOIN users u ON u.id = i.user_id WHERE i.days_credited > 0 AND u.deleted_at IS NULL ORDER BY i.id' . ($lock ? ' FOR UPDATE' : ''))->fetchAll();
  $have = $p->prepare('SELECT earning_day, level FROM referral_commissions WHERE investment_id = ?');
  $out = [];
  foreach ($invs as $inv) {
    $uplines = daily_referral_uplines($p, (int)$inv['user_id']);
    if (!$uplines) continue;
    $have->execute([(int)$inv['id']]);
    $done = [];
    foreach ($have->fetchAll() as $r) $done[$r['level'] . ':' . $r['earning_day']] = true;
    foreach ($uplines as $level => $uid) {
      $days = [];
      for ($d = 1; $d <= (int)$inv['days_credited']; $d++) if (!isset($done["$level:$d"])) $days[] = $d;
      $per = daily_referral_commission((int)$inv['daily_paise'], $level);
      if (!$days || $per <= 0) continue;
      $out[] = ['inv' => $inv, 'level' => $level, 'beneficiary' => $uid, 'days' => $days, 'per' => $per, 'amount' => $per * count($days)];
    }
  }
  return $out;
}

/** Credits missing commissions to wallets; the referral_commissions unique key blocks any double payment. */
function credit_missing_commissions(PDO $p, array $onlyUserIds, int $adminId): int {
  $lines = missing_commissions($p, true);
  if ($onlyUserIds) $lines = array_values(array_filter($lines, fn($l) => in_array($l['beneficiary'], $onlyUserIds, true)));
  $ids = array_values(array_unique(array_map(fn($l) => $l['beneficiary'], $lines))); sort($ids, SORT_NUMERIC);
  foreach ($ids as $id) lock_wallet($p, $id);
  $ins = $p->prepare('INSERT INTO referral_commissions (investment_id, earning_day, source_user_id, beneficiary_user_id, level, rate_percent, daily_earning_paise, amount_paise) VALUES (?,?,?,?,?,?,?,?)');
  $total = 0;
  foreach ($lines as $l) {
    $inv = $l['inv'];
    foreach ($l['days'] as $d) $ins->execute([(int)$inv['id'], $d, (int)$inv['user_id'], $l['beneficiary'], $l['level'], DAILY_REFERRAL_RATES[$l['level']], (int)$inv['daily_paise'], $l['per']]);
    $w = lock_wallet($p, $l['beneficiary']);
    $p->prepare('UPDATE wallets SET withdrawable_paise = withdrawable_paise + ?, total_earned_paise = total_earned_paise + ? WHERE user_id = ?')->execute([$l['amount'], $l['amount'], $l['beneficiary']]);
    $bal = (int)$w['deposit_paise'] + (int)$w['withdrawable_paise'] + $l['amount'];
    record_wallet_tx($p, $l['beneficiary'], 'referral', 'withdrawable', 'credit', $l['amount'], $bal, $inv['public_id'], 'success', "Level {$l['level']} missed daily commission (" . DAILY_REFERRAL_RATES[$l['level']] . "%), member {$inv['user_id']}, " . count($l['days']) . ' day(s)');
    $total += $l['amount'];
  }
  $p->prepare("INSERT INTO admin_activity_logs (admin_id, action, target_type, target_id, details) VALUES (?, 'missing_commission_credit', 'wallets', ?, ?)")->execute([$adminId, (string)count($ids), json_encode(['amountPaise' => $total, 'users' => count($ids)])]);
  return $total;
}
