<?php
declare(strict_types=1);

const JOINING_BONUS_PAISE = 11000;
const JOINING_BONUS_INR = 110;

/** Pure eligibility rule: only first active paid investment when no joining bonus was ever awarded. */
function joining_bonus_eligible_for_purchase(int $investmentCount, string $status, int $amountPaise, bool $alreadyAwarded): bool {
  return $investmentCount === 1 && $status === 'active' && $amountPaise > 0 && !$alreadyAwarded;
}

/** Returns true when a user has never invested and has not claimed the ₹110 joining bonus. */
function joining_bonus_eligible(PDO $p, int $userId): bool {
  $jb = $p->prepare('SELECT 1 FROM joining_bonuses WHERE user_id = ? LIMIT 1');
  $jb->execute([$userId]);
  if ($jb->fetchColumn()) return false;

  $inv = $p->prepare('SELECT 1 FROM investments WHERE user_id = ? LIMIT 1');
  $inv->execute([$userId]);
  return !$inv->fetchColumn();
}

/**
 * Credits the ₹110 first-investment joining bonus once per user inside the purchase transaction.
 * Precondition: caller holds the user wallet lock inside an active transaction after inserting the investment.
 */
function award_joining_bonus(PDO $p, int $userId, string $investmentRef): array {
  if (!$p->inTransaction()) {
    throw new LogicException('Joining bonus requires an active purchase transaction');
  }

  $is = $p->prepare('SELECT id, status, amount_paise FROM investments WHERE user_id = ? AND public_id = ? LIMIT 1 FOR UPDATE');
  $is->execute([$userId, $investmentRef]);
  $inv = $is->fetch();
  if (!$inv) return ['credited' => false, 'amount' => 0];

  $cnt = $p->prepare('SELECT COUNT(*) FROM investments WHERE user_id = ?');
  $cnt->execute([$userId]);
  $investmentCount = (int)$cnt->fetchColumn();

  $already = $p->prepare('SELECT 1 FROM joining_bonuses WHERE user_id = ? LIMIT 1 FOR UPDATE');
  $already->execute([$userId]);
  $alreadyAwarded = (bool)$already->fetchColumn();

  if (!joining_bonus_eligible_for_purchase($investmentCount, (string)$inv['status'], (int)$inv['amount_paise'], $alreadyAwarded)) {
    return ['credited' => false, 'amount' => 0];
  }

  $ins = $p->prepare('INSERT IGNORE INTO joining_bonuses (user_id, investment_id, amount_paise) VALUES (?, ?, ?)');
  $ins->execute([$userId, (int)$inv['id'], JOINING_BONUS_PAISE]);
  if ($ins->rowCount() !== 1) {
    return ['credited' => false, 'amount' => 0];
  }

  $w = lock_wallet($p, $userId);
  $dep = (int)$w['deposit_paise'];
  $wdr = (int)$w['withdrawable_paise'] + JOINING_BONUS_PAISE;
  $p->prepare('UPDATE wallets SET withdrawable_paise = withdrawable_paise + ?, total_earned_paise = total_earned_paise + ? WHERE user_id = ?')
    ->execute([JOINING_BONUS_PAISE, JOINING_BONUS_PAISE, $userId]);

  $txRef = record_wallet_tx(
    $p,
    $userId,
    'joining_bonus',
    'withdrawable',
    'credit',
    JOINING_BONUS_PAISE,
    $dep + $wdr,
    $investmentRef,
    'success',
    'First investment ₹110 joining bonus'
  );
  $p->prepare('UPDATE joining_bonuses SET tx_ref = ? WHERE user_id = ?')->execute([$txRef, $userId]);

  return ['credited' => true, 'amount' => JOINING_BONUS_INR, 'txRef' => $txRef];
}

