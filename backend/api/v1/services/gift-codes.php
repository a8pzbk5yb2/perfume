<?php
declare(strict_types=1);

const GIFT_CODE_PATTERN = '/^[A-Z0-9_-]{3,40}$/';

/** Normalizes user-entered or admin-created gift codes to trimmed uppercase ASCII. */
function normalize_gift_code(string $raw): string {
  return strtoupper(trim($raw));
}

/** Pure gift code eligibility check given locked code state, prior redemption flag, and current UTC timestamp. */
function gift_code_redeemable(?array $giftCode, bool $alreadyRedeemed, int $nowTs): array {
  if (!$giftCode) {
    return ['ok' => false, 'status' => 404, 'code' => 'not_found', 'message' => 'Gift code is invalid'];
  }
  if (($giftCode['status'] ?? '') !== 'active') {
    return ['ok' => false, 'status' => 409, 'code' => 'inactive', 'message' => 'This gift code is currently paused'];
  }
  if (!empty($giftCode['expires_at'])) {
    $expTs = strtotime((string)$giftCode['expires_at'] . ' UTC');
    if ($expTs !== false && $expTs <= $nowTs) {
      return ['ok' => false, 'status' => 409, 'code' => 'expired', 'message' => 'This gift code has expired'];
    }
  }
  if ($alreadyRedeemed) {
    return ['ok' => false, 'status' => 409, 'code' => 'already_redeemed', 'message' => 'You have already redeemed this gift code'];
  }
  $maxUses = $giftCode['max_uses'] ?? null;
  if ($maxUses !== null && (int)$giftCode['uses'] >= (int)$maxUses) {
    return ['ok' => false, 'status' => 409, 'code' => 'limit_reached', 'message' => 'This gift code has reached its redemption limit'];
  }
  if ((int)($giftCode['reward_paise'] ?? 0) <= 0) {
    return ['ok' => false, 'status' => 409, 'code' => 'invalid_reward', 'message' => 'Gift code has no reward value'];
  }
  return ['ok' => true, 'status' => 200, 'code' => 'ok', 'message' => 'Eligible'];
}

/**
 * Validates and atomically credits a gift code into the user's withdrawable wallet.
 * Precondition: caller runs inside an active PDO transaction.
 */
function redeem_gift_code(PDO $p, int $userId, string $rawCode): array {
  if (!$p->inTransaction()) {
    throw new LogicException('Gift code redemption requires an active transaction');
  }

  $code = normalize_gift_code($rawCode);
  if ($code === '' || !preg_match(GIFT_CODE_PATTERN, $code)) {
    fail(422, 'validation', 'Enter a valid gift code (3-40 letters, numbers, - or _)', ['code' => 'Enter a valid gift code']);
  }

  $gs = $p->prepare('SELECT * FROM gift_codes WHERE code = ? LIMIT 1 FOR UPDATE');
  $gs->execute([$code]);
  $gc = $gs->fetch();

  $already = false;
  if ($gc) {
    $rs = $p->prepare('SELECT 1 FROM gift_code_redemptions WHERE gift_code_id = ? AND user_id = ? LIMIT 1 FOR UPDATE');
    $rs->execute([(int)$gc['id'], $userId]);
    $already = (bool)$rs->fetchColumn();
  }

  $nowTs = (int)$p->query('SELECT UNIX_TIMESTAMP(UTC_TIMESTAMP())')->fetchColumn();
  $check = gift_code_redeemable($gc ?: null, $already, $nowTs);
  if (!$check['ok']) {
    fail((int)$check['status'], (string)$check['code'], (string)$check['message']);
  }

  $gcId = (int)$gc['id'];
  $rewardPaise = (int)$gc['reward_paise'];

  $ins = $p->prepare('INSERT IGNORE INTO gift_code_redemptions (gift_code_id, user_id, code, title, amount_paise) VALUES (?, ?, ?, ?, ?)');
  $ins->execute([$gcId, $userId, (string)$gc['code'], (string)$gc['title'], $rewardPaise]);
  if ($ins->rowCount() !== 1) {
    fail(409, 'already_redeemed', 'You have already redeemed this gift code');
  }

  $up = $p->prepare('UPDATE gift_codes SET uses = uses + 1 WHERE id = ? AND (max_uses IS NULL OR uses < max_uses)');
  $up->execute([$gcId]);
  if ($up->rowCount() !== 1) {
    fail(409, 'limit_reached', 'This gift code has reached its redemption limit');
  }

  $w = lock_wallet($p, $userId);
  $dep = (int)$w['deposit_paise'];
  $wdr = (int)$w['withdrawable_paise'] + $rewardPaise;
  $p->prepare('UPDATE wallets SET withdrawable_paise = withdrawable_paise + ?, total_earned_paise = total_earned_paise + ? WHERE user_id = ?')
    ->execute([$rewardPaise, $rewardPaise, $userId]);

  $txRef = record_wallet_tx(
    $p,
    $userId,
    'gift_code',
    'withdrawable',
    'credit',
    $rewardPaise,
    $dep + $wdr,
    (string)$gc['public_id'],
    'success',
    'Gift code ' . $gc['code'] . ' redeemed'
  );
  $p->prepare('UPDATE gift_code_redemptions SET tx_ref = ? WHERE gift_code_id = ? AND user_id = ?')
    ->execute([$txRef, $gcId, $userId]);

  $updatedWallet = lock_wallet($p, $userId);
  return [
    'code' => (string)$gc['code'],
    'title' => (string)$gc['title'],
    'reward' => paise_to_inr($rewardPaise),
    'txRef' => $txRef,
    'redeemedAt' => gmdate('c'),
    'wallet' => wallet_out($updatedWallet),
  ];
}
