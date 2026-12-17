<?php
declare(strict_types=1);
/** Atomic wallet, ledger, daily earnings accrual, and referral bonus helpers. */

require_once __DIR__ . '/gift-codes.php';
require_once __DIR__ . '/joining-bonus.php';
require_once __DIR__ . '/plan-referral-rewards.php';
const DAILY_REFERRAL_RATES = ['B' => 8, 'C' => 4, 'D' => 2];
const DAILY_CLAIM_INTERVAL_SECONDS = 86400;

/** Formats level-specific referral display label used on History screens. */
function referral_history_label(?string $note): string {
  if (is_string($note) && preg_match('/^Level ([BCD])\b/i', trim($note), $m)) {
    return 'Level ' . strtoupper($m[1]) . ' Income';
  }
  return 'Referral Bonus';
}

/** Round each day's commission to the nearest paise, without floating point. */
function daily_referral_commission(int $dailyPaise, string $level): int {
  if ($dailyPaise < 0 || !isset(DAILY_REFERRAL_RATES[$level])) {
    throw new InvalidArgumentException('Invalid daily earning or referral level');
  }
  $rate = DAILY_REFERRAL_RATES[$level];
  return intdiv($dailyPaise, 100) * $rate + intdiv(($dailyPaise % 100) * $rate + 50, 100);
}

/** Follow actual inviter edges; missing users end the chain and cycles never pay twice. */
function daily_referral_uplines(PDO $p, int $sourceUserId): array {
  $seen = [$sourceUserId => true];
  $uplines = [];
  $currentId = $sourceUserId;
  $s = $p->prepare('SELECT r.referrer_user_id, u.deleted_at FROM referrals r JOIN users u ON u.id = r.referrer_user_id WHERE r.referred_user_id = ?');
  foreach (DAILY_REFERRAL_RATES as $level => $rate) {
    $s->execute([$currentId]);
    $row = $s->fetch();
    if (!$row) break;
    $currentId = (int)$row['referrer_user_id'];
    if (isset($seen[$currentId])) break;
    $seen[$currentId] = true;
    // Deleted accounts are not paid; their parents keep their original level/rate.
    if ($row['deleted_at'] === null) $uplines[$level] = $currentId;
  }
  return $uplines;
}

/** Called only inside the earnings transaction with beneficiary wallets already locked. */
function credit_daily_referral_commissions(PDO $p, array $inv, int $targetDays, array $uplines): void {
  $insert = $p->prepare('INSERT INTO referral_commissions (investment_id, earning_day, source_user_id, beneficiary_user_id, level, rate_percent, daily_earning_paise, amount_paise) VALUES (?,?,?,?,?,?,?,?)');
  foreach ($uplines as $level => $beneficiaryId) {
    $dailyCommission = daily_referral_commission((int)$inv['daily_paise'], $level);
    for ($day = (int)$inv['days_credited'] + 1; $day <= $targetDays; $day++) {
      // A uniqueness failure aborts the entire earning transaction, never a partial credit.
      $insert->execute([(int)$inv['id'], $day, (int)$inv['user_id'], $beneficiaryId, $level, DAILY_REFERRAL_RATES[$level], (int)$inv['daily_paise'], $dailyCommission]);
    }
    $amount = $dailyCommission * ($targetDays - (int)$inv['days_credited']);
    if ($amount <= 0) continue;
    $w = lock_wallet($p, $beneficiaryId);
    $p->prepare('UPDATE wallets SET withdrawable_paise = withdrawable_paise + ?, total_earned_paise = total_earned_paise + ? WHERE user_id = ?')
      ->execute([$amount, $amount, $beneficiaryId]);
    $balance = (int)$w['deposit_paise'] + (int)$w['withdrawable_paise'] + $amount;
    $firstDay = (int)$inv['days_credited'] + 1;
    $rate = DAILY_REFERRAL_RATES[$level];
    $dayText = $firstDay === $targetDays ? "Day $targetDays" : "Days $firstDay-$targetDays";
    $planName = trim((string)($inv['plan_name'] ?? 'Plan'));
    record_wallet_tx($p, $beneficiaryId, 'referral', 'withdrawable', 'credit', $amount, $balance, $inv['public_id'], 'success', "Level $level ($rate%) commission · $planName · $dayText");
  }
}

function paise_to_inr(int $paise): float {
  return round($paise / 100, 2);
}

function inr_to_paise(int|float|string $inr): int {
  return (int)round(((float)$inr) * 100);
}

function make_ref(string $prefix): string {
  return $prefix . gmdate('ymdHis') . strtoupper(bin2hex(random_bytes(3)));
}

function ensure_wallet(PDO $p, int $userId): void {
  $p->prepare('INSERT IGNORE INTO wallets (user_id) VALUES (?)')->execute([$userId]);
}

function lock_wallet(PDO $p, int $userId): array {
  ensure_wallet($p, $userId);
  $s = $p->prepare('SELECT * FROM wallets WHERE user_id = ? FOR UPDATE');
  $s->execute([$userId]);
  return $s->fetch();
}

function wallet_out(array $w): array {
  $dep = (int)$w['deposit_paise'];
  $wdr = (int)$w['withdrawable_paise'];
  return [
    'depositBalance' => paise_to_inr($dep),
    'withdrawableBalance' => paise_to_inr($wdr),
    'pendingWithdrawalBalance' => paise_to_inr((int)($w['pending_withdrawal_paise'] ?? 0)),
    'availableBalance' => paise_to_inr($dep + $wdr),
    'totalDeposited' => paise_to_inr((int)$w['total_deposited_paise']),
    'totalEarned' => paise_to_inr((int)$w['total_earned_paise']),
    'totalWithdrawn' => paise_to_inr((int)$w['total_withdrawn_paise']),
  ];
}

function record_wallet_tx(
  PDO $p,
  int $userId,
  string $type,
  string $bucket,
  string $dir,
  int $amountPaise,
  int $balAfterPaise,
  ?string $refId,
  string $status = 'success',
  string $note = ''
): string {
  $txRef = make_ref('TXN');
  $p->prepare('INSERT INTO wallet_transactions (tx_ref, user_id, type, bucket, direction, amount_paise, balance_after_paise, ref_id, status, note) VALUES (?,?,?,?,?,?,?,?,?,?)')
    ->execute([$txRef, $userId, $type, $bucket, $dir, $amountPaise, $balAfterPaise, $refId, $status, substr($note, 0, 255)]);
  return $txRef;
}

/** Maps live withdrawal workflow states onto transaction display status (pending, processing, success, failed). */
function tx_display_status(string $txStatus, ?string $withdrawalStatus = null): string {
  if ($withdrawalStatus === null || $withdrawalStatus === '') return $txStatus;
  return match ($withdrawalStatus) {
    'PENDING_ADMIN_APPROVAL' => 'pending',
    'APPROVED', 'PROCESSING', 'API_UNKNOWN' => 'processing',
    'SUCCESS' => 'success',
    'FAILED', 'REJECTED' => 'failed',
    default => $txStatus,
  };
}

/** Fetches user wallet transactions joined with live withdrawal workflow status. */
function fetch_user_wallet_transactions(PDO $p, int $userId, int $limit = 100, string $type = 'all'): array {
  $allowed = ['deposit', 'withdrawal', 'investment', 'earning', 'task', 'referral', 'refund', 'admin_adjust', 'joining_bonus', 'gift_code'];
  $where = ['t.user_id = ?'];
  $params = [$userId];
  if (in_array($type, $allowed, true)) {
    $where[] = 't.type = ?';
    $params[] = $type;
  }
  $limit = max(1, min(500, $limit));
  $sql = "SELECT t.*, w.status AS withdrawal_status
    FROM wallet_transactions t
    LEFT JOIN withdrawals w ON t.type = 'withdrawal' AND w.user_id = t.user_id AND w.order_id = t.ref_id
    WHERE " . implode(' AND ', $where) . " ORDER BY t.id DESC LIMIT $limit";
  $s = $p->prepare($sql);
  $s->execute($params);
  return $s->fetchAll();
}

/** Computes daily claim availability resetting at 24:00 (00:00 Asia/Kolkata) each night. */
function investment_claim_state(array $inv, ?int $nowTs = null): array {
  $now = $nowTs ?? time();
  $status = (string)($inv['status'] ?? 'active');
  $duration = max(0, (int)($inv['duration_days'] ?? 0));
  $credited = max(0, (int)($inv['days_credited'] ?? 0));
  if ($status !== 'active' || $duration <= 0 || $credited >= $duration) {
    return ['canClaim' => false, 'nextClaimAtTs' => null, 'nextClaimAt' => null, 'reason' => 'completed'];
  }

  $todayBounds = ist_day_utc_bounds($now);
  $todayStartTs = (int)strtotime($todayBounds['start'] . ' UTC');
  $todayEndTs = (int)strtotime($todayBounds['end'] . ' UTC');

  $lastRaw = $inv['last_credited_at'] ?? null;
  $hasLast = $credited > 0 && is_string($lastRaw) && $lastRaw !== '';
  $anchorRaw = $hasLast ? $lastRaw : (string)$inv['started_at'];
  $anchorTs = strtotime($anchorRaw . ' UTC');
  if ($anchorTs === false) $anchorTs = $now;

  // Legacy fallback if days_credited > 0 with null last_credited_at: require credited IST midnights since started_at.
  if ($credited > 0 && !$hasLast) {
    $startIstMidnight = (new DateTimeImmutable('@' . $anchorTs))->setTimezone(new DateTimeZone('Asia/Kolkata'))->setTime(0, 0);
    $unlockTs = $startIstMidnight->modify('+' . ($credited + 1) . ' days')->getTimestamp();
    $canClaim = $now >= $unlockTs;
    $nextClaimAtTs = $canClaim ? $todayEndTs : max($todayEndTs, $unlockTs);
    return [
      'canClaim' => $canClaim,
      'nextClaimAtTs' => $nextClaimAtTs,
      'nextClaimAt' => gmdate('c', $nextClaimAtTs),
      'reason' => $canClaim ? null : 'cooldown',
    ];
  }

  // Unlocks once purchase day (days_credited=0) or last claim day is before today's 00:00 IST.
  $canClaim = $anchorTs < $todayStartTs;
  return [
    'canClaim' => $canClaim,
    'nextClaimAtTs' => $todayEndTs,
    'nextClaimAt' => gmdate('c', $todayEndTs),
    'reason' => $canClaim ? null : 'cooldown',
  ];
}

/**
 * Atomically claims 1 due daily return for an active investment and credits B/C/D upline commissions.
 * Resets nightly at 24:00 IST (00:00 Asia/Kolkata); total plan duration days remain claimable without expiry.
 */
function claim_investment_day(int $userId, string $publicId): array {
  return tx(function (PDO $txp) use ($userId, $publicId): array {
    $is = $txp->prepare('SELECT i.*, p.name AS plan_name, p.icon AS plan_icon, p.image_url AS plan_image_url FROM investments i JOIN plans p ON p.id = i.plan_id WHERE i.public_id = ? AND i.user_id = ? FOR UPDATE');
    $is->execute([$publicId, $userId]);
    $inv = $is->fetch();
    if (!$inv) fail(404, 'not_found', 'Investment not found');

    $nowTs = (int)$txp->query('SELECT UNIX_TIMESTAMP(UTC_TIMESTAMP())')->fetchColumn();
    $state = investment_claim_state($inv, $nowTs);
    if ($state['reason'] === 'completed') {
      fail(422, 'completed', 'All daily returns for this plan have already been claimed.');
    }
    if (!$state['canClaim']) {
      $waitSec = max(1, (int)$state['nextClaimAtTs'] - $nowTs);
      $hrs = intdiv($waitSec, 3600);
      $mins = intdiv($waitSec % 3600, 60);
      $waitText = $hrs > 0 ? "{$hrs}h {$mins}m" : max(1, $mins) . 'm';
      fail(409, 'claim_cooldown', "Next claim resets at 24:00 (in $waitText).");
    }

    $uplines = daily_referral_uplines($txp, $userId);
    // Deterministic ordering prevents concurrent downlines locking shared wallets in reverse order.
    $walletIds = array_values(array_unique(array_merge([$userId], array_values($uplines))));
    sort($walletIds, SORT_NUMERIC);
    foreach ($walletIds as $walletId) lock_wallet($txp, $walletId);

    $w = lock_wallet($txp, $userId);
    $dep = (int)$w['deposit_paise'];
    $wdr = (int)$w['withdrawable_paise'];

    $targetDay = (int)$inv['days_credited'] + 1;
    $dailyPaise = (int)$inv['daily_paise'];
    $nextStatus = $targetDay >= (int)$inv['duration_days'] ? 'completed' : 'active';
    $txp->prepare('UPDATE investments SET days_credited = ?, last_credited_at = UTC_TIMESTAMP(), status = ? WHERE id = ?')
      ->execute([$targetDay, $nextStatus, (int)$inv['id']]);

    if ($dailyPaise > 0) {
      $wdr += $dailyPaise;
      $txp->prepare('UPDATE wallets SET withdrawable_paise = withdrawable_paise + ?, total_earned_paise = total_earned_paise + ? WHERE user_id = ?')
        ->execute([$dailyPaise, $dailyPaise, $userId]);
      $planName = trim((string)($inv['plan_name'] ?? 'Plan'));
      record_wallet_tx($txp, $userId, 'earning', 'withdrawable', 'credit', $dailyPaise, $dep + $wdr, $inv['public_id'], 'success', "Daily income claimed · $planName (Day $targetDay/{$inv['duration_days']})");
      credit_daily_referral_commissions($txp, $inv, $targetDay, $uplines);
    }

    $invStmt = $txp->prepare('SELECT i.*, p.name AS plan_name, p.icon AS plan_icon, p.image_url AS plan_image_url FROM investments i JOIN plans p ON p.id = i.plan_id WHERE i.id = ?');
    $invStmt->execute([(int)$inv['id']]);
    $invRow = $invStmt->fetch();
    $wStmt = $txp->prepare('SELECT * FROM wallets WHERE user_id = ?');
    $wStmt->execute([$userId]);
    $lastTs = strtotime((string)($invRow['last_credited_at'] ?? '') . ' UTC');
    return [
      'investmentRow' => $invRow,
      'walletRow' => $wStmt->fetch(),
      'claimedPaise' => $dailyPaise,
      'day' => $targetDay,
      'nowTs' => $lastTs !== false ? max($nowTs, $lastTs) : $nowTs,
    ];
  });
}

const DAILY_INCOME_TX_TYPES = ['earning', 'referral', 'task', 'joining_bonus', 'gift_code', 'admin_adjust'];

/** Returns UTC bounds [start, end] for the Asia/Kolkata calendar day containing $nowTs. */
function ist_day_utc_bounds(int $nowTs): array {
  $local = (new DateTimeImmutable('@' . $nowTs))->setTimezone(new DateTimeZone('Asia/Kolkata'));
  $start = $local->setTime(0, 0);
  $end = $start->modify('+1 day');
  $utc = new DateTimeZone('UTC');
  return [
    'start' => $start->setTimezone($utc)->format('Y-m-d H:i:s'),
    'end' => $end->setTimezone($utc)->format('Y-m-d H:i:s'),
  ];
}

/** Pure sum of credited income rows (in paise) falling inside the IST day bounds. */
function sum_daily_income_paise(array $rows, array $bounds): int {
  $sum = 0;
  foreach ($rows as $r) {
    if (($r['direction'] ?? '') !== 'credit' || ($r['status'] ?? '') !== 'success') continue;
    $type = (string)($r['type'] ?? '');
    if (!in_array($type, DAILY_INCOME_TX_TYPES, true)) continue;
    if ($type === 'admin_adjust' && ($r['bucket'] ?? '') === 'deposit') continue;
    $at = (string)($r['created_at'] ?? '');
    if ($at === '' || $at < $bounds['start'] || $at >= $bounds['end']) continue;
    $sum += max(0, (int)($r['amount_paise'] ?? 0));
  }
  return $sum;
}

/** Returns user's credited income in paise for the current Asia/Kolkata calendar day. */
function user_today_income_paise(PDO $p, int $userId, int $nowTs): int {
  $bounds = ist_day_utc_bounds($nowTs);
  $placeholders = implode(',', array_fill(0, count(DAILY_INCOME_TX_TYPES), '?'));
  $s = $p->prepare("SELECT COALESCE(SUM(amount_paise), 0) FROM wallet_transactions WHERE user_id = ? AND direction = 'credit' AND status = 'success' AND type IN ($placeholders) AND NOT (type = 'admin_adjust' AND bucket = 'deposit') AND created_at >= ? AND created_at < ?");
  $s->execute(array_merge([$userId], DAILY_INCOME_TX_TYPES, [$bounds['start'], $bounds['end']]));
  return (int)$s->fetchColumn();
}

const ADMIN_ADJUST_MAX_PAISE = 1000000000;

/** Pure wallet bucket calculation & validation for admin credit/debit adjustments. */
function compute_admin_wallet_adjustment(int $depPaise, int $wdrPaise, string $direction, string $bucket, int $amountPaise): array {
  if (!in_array($direction, ['credit', 'debit'], true)) {
    return ['ok' => false, 'code' => 'validation', 'message' => 'Select Credit or Debit'];
  }
  if (!in_array($bucket, ['deposit', 'withdrawable'], true)) {
    return ['ok' => false, 'code' => 'validation', 'message' => 'Select Deposit or Withdrawable wallet'];
  }
  if ($amountPaise < 1 || $amountPaise > ADMIN_ADJUST_MAX_PAISE) {
    return ['ok' => false, 'code' => 'validation', 'message' => 'Enter an amount from ₹0.01 to ₹1,00,00,000'];
  }
  if ($direction === 'debit') {
    if ($bucket === 'deposit' && $depPaise < $amountPaise) {
      return ['ok' => false, 'code' => 'insufficient_balance', 'message' => 'Insufficient deposit balance to debit'];
    }
    if ($bucket === 'withdrawable' && $wdrPaise < $amountPaise) {
      return ['ok' => false, 'code' => 'insufficient_balance', 'message' => 'Insufficient withdrawable balance to debit'];
    }
  }
  $delta = $direction === 'credit' ? $amountPaise : -$amountPaise;
  return [
    'ok' => true,
    'depositPaise' => $bucket === 'deposit' ? $depPaise + $delta : $depPaise,
    'withdrawablePaise' => $bucket === 'withdrawable' ? $wdrPaise + $delta : $wdrPaise,
  ];
}

/** Atomically credits or debits a user's Deposit or Withdrawable wallet bucket and logs the ledger tx. */
function admin_adjust_user_wallet(int $userId, string $direction, string $bucket, int $amountPaise, string $note = ''): array {
  return tx(function (PDO $txp) use ($userId, $direction, $bucket, $amountPaise, $note): array {
    $w = lock_wallet($txp, $userId);
    $dep = (int)$w['deposit_paise'];
    $wdr = (int)$w['withdrawable_paise'];
    $calc = compute_admin_wallet_adjustment($dep, $wdr, $direction, $bucket, $amountPaise);
    if (!$calc['ok']) {
      fail(422, $calc['code'], $calc['message'], ['amount' => $calc['message']]);
    }

    $newDep = $calc['depositPaise'];
    $newWdr = $calc['withdrawablePaise'];
    $txp->prepare('UPDATE wallets SET deposit_paise = ?, withdrawable_paise = ? WHERE user_id = ?')
      ->execute([$newDep, $newWdr, $userId]);

    $refId = make_ref('ADJ');
    $bucketLabel = $bucket === 'deposit' ? 'Deposit' : 'Withdrawable';
    $verb = $direction === 'credit' ? 'credited' : 'debited';
    $cleanNote = trim($note);
    $txNote = $cleanNote !== '' ? "$bucketLabel $verb: $cleanNote" : "Admin $verb $bucketLabel balance";
    $txRef = record_wallet_tx($txp, $userId, 'admin_adjust', $bucket, $direction, $amountPaise, $newDep + $newWdr, $refId, 'success', $txNote);

    $ws = $txp->prepare('SELECT * FROM wallets WHERE user_id = ?');
    $ws->execute([$userId]);
    $ts = $txp->prepare('SELECT * FROM wallet_transactions WHERE tx_ref = ?');
    $ts->execute([$txRef]);
    return ['walletRow' => $ws->fetch(), 'txRow' => $ts->fetch()];
  });
}

