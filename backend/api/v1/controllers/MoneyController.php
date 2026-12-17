<?php
declare(strict_types=1);
/** User real-money endpoints: wallet, bank accounts, deposits, withdrawals, investments, daily claims, transactions. */
require_once dirname(__DIR__) . '/services/deposits.php';

function mask_acc(string $acc): string {
  $len = strlen($acc);
  return $len <= 4 ? $acc : '•••• ' . substr($acc, -4);
}

function bank_out(array $b): array {
  $b = bank_plain($b);
  return [
    'id' => (string)$b['id'],
    'bankName' => $b['bank_name'],
    'accountNumber' => mask_acc($b['account_number']),
    'accountName' => $b['account_name'],
    'ifsc' => $b['ifsc'],
    'isDefault' => (bool)$b['is_default'],
  ];
}

function tx_out(array $t, bool $forAdmin = false): array {
  $labels = [
    'deposit' => 'Deposit', 'withdrawal' => 'Withdrawal', 'investment' => 'Investment',
    'earning' => 'Daily Earning', 'task' => 'Task Reward', 'referral' => 'Referral Bonus',
    'refund' => 'Refund', 'admin_adjust' => 'Adjustment', 'joining_bonus' => 'Joining Bonus', 'gift_code' => 'Gift Code',
  ];
  $typeLabel = $t['type'] === 'referral'
    ? referral_history_label($t['note'] ?? null)
    : ($labels[$t['type']] ?? ucfirst($t['type']));
  $note = $t['note'];
  if ($t['type'] === 'withdrawal' && $note === 'Withdrawal requested — full amount held pending admin approval') {
    $note = '';
  }
  if (!$forAdmin && is_string($note)) {
    $note = user_safe_payment_text($note, (string)($t['withdrawal_status'] ?? ''));
  }
  return [
    'id' => $t['tx_ref'],
    'type' => $typeLabel,
    'rawType' => $t['type'],
    'bucket' => $t['bucket'],
    'direction' => $t['direction'],
    'amount' => paise_to_inr((int)$t['amount_paise']),
    'balanceAfter' => paise_to_inr((int)$t['balance_after_paise']),
    'ref' => $t['ref_id'] ?? $t['tx_ref'],
    'status' => tx_display_status((string)$t['status'], is_string($t['withdrawal_status'] ?? null) ? $t['withdrawal_status'] : null),
    'note' => $note,
    'date' => iso_utc($t['created_at']),
  ];
}

function deposit_out(array $d, bool $forAdmin = false): array {
  $note = deposit_decode_admin_note(is_string($d['raw_callback'] ?? null) ? $d['raw_callback'] : null);
  if (!$forAdmin && is_string($note)) {
    $note = user_safe_payment_text($note);
  }
  return [
    'id' => $d['order_id'],
    'amount' => paise_to_inr((int)$d['amount_paise']),
    'method' => $forAdmin ? 'MXPay' : 'UPI',
    'gatewayOrderNo' => $d['gateway_order_no'],
    'platformId' => $d['platform_id'],
    'paymentLink' => $d['payment_link'],
    'status' => $d['status'],
    'note' => $note,
    'date' => iso_utc($d['created_at']),
    'paidAt' => iso_utc($d['paid_at']),
  ];
}

function withdrawal_out(array $w, bool $forAdmin = false): array {
  $w = bank_plain($w);
  $rawNote = (string)($w['gateway_message'] ?? '');
  return [
    'id' => $w['order_id'],
    'amount' => paise_to_inr((int)$w['amount_paise']),
    'feePercent' => (int)$w['fee_basis_points'] / 100,
    'feeAmount' => paise_to_inr((int)$w['fee_paise']),
    'netPayout' => paise_to_inr((int)$w['net_paise']),
    'earnedFee' => paise_to_inr((int)$w['earned_fee_paise']),
    'refundedAmount' => paise_to_inr((int)$w['refunded_paise']),
    'gatewayTransactionId' => $w['gateway_transaction_id'],
    'completedAt' => iso_utc($w['completed_at']),
    'method' => $w['bank_name'] . ' ' . mask_acc($w['account_number']),
    'bankName' => $w['bank_name'],
    'accountNumber' => mask_acc($w['account_number']),
    'accountName' => $w['account_name'],
    'ifsc' => $w['ifsc'],
    'status' => $w['status'],
    'note' => $forAdmin ? $rawNote : user_safe_payment_text($rawNote, (string)$w['status']),
    'date' => iso_utc($w['created_at']),
    'reviewedAt' => iso_utc($w['reviewed_at']),
  ];
}

function investment_out(array $i, ?int $nowTs = null): array {
  $claim = investment_claim_state($i, $nowTs);
  return [
    'id' => $i['public_id'],
    'planId' => (string)$i['plan_id'],
    'planName' => $i['plan_name'] ?? 'Plan',
    'planIcon' => $i['plan_icon'] ?? 'zap',
    'planImageUrl' => $i['plan_image_url'] ?? null,
    'amount' => paise_to_inr((int)$i['amount_paise']),
    'daily' => paise_to_inr((int)$i['daily_paise']),
    'duration' => (int)$i['duration_days'],
    'daysCredited' => (int)$i['days_credited'],
    'start' => iso_utc($i['started_at']),
    'status' => $i['status'],
    'canClaim' => $claim['canClaim'],
    'nextClaimAt' => $claim['nextClaimAt'],
  ];
}

function money_wallet(): never {
  $u = require_user();
  $uid = (int)$u['id'];
  $p = db();
  ensure_wallet($p, $uid);

  $ws = $p->prepare('SELECT * FROM wallets WHERE user_id = ?');
  $ws->execute([$uid]);
  $w = $ws->fetch();

  $bs = $p->prepare('SELECT * FROM bank_accounts WHERE user_id = ? AND deleted_at IS NULL ORDER BY is_default DESC, id DESC');
  $bs->execute([$uid]);
  $banks = array_map('bank_out', $bs->fetchAll());

  $txs = array_map('tx_out', fetch_user_wallet_transactions($p, $uid, 20));

  ok(['wallet' => wallet_out($w), 'bankAccounts' => $banks, 'recentTransactions' => $txs, 'joiningBonusEligible' => joining_bonus_eligible(db(), $uid)]);
}

function money_bank_list(): never {
  $u = require_user();
  $s = db()->prepare('SELECT * FROM bank_accounts WHERE user_id = ? AND deleted_at IS NULL ORDER BY is_default DESC, id DESC');
  $s->execute([(int)$u['id']]);
  ok(['bankAccounts' => array_map('bank_out', $s->fetchAll())]);
}

function money_bank_add(): never {
  $u = require_user();
  $uid = (int)$u['id'];
  $b = body();
  $v = new V($b);
  $bankName = $v->str('bankName', 2, 120, null, 'Enter bank name');
  $accNum = $v->str('accountNumber', 6, 34, '/^[0-9]{6,34}$/', 'Enter a valid bank account number (digits only)');
  $accName = $v->str('accountName', 2, 100, RE_NAME, 'Enter account holder name');
  $ifsc = strtoupper($v->str('ifsc', 11, 11, '/^[A-Za-z]{4}0[A-Za-z0-9]{6}$/', 'Enter a valid 11-character IFSC code'));
  $v->done();

  $row = tx(function (PDO $p) use ($uid, $bankName, $accNum, $accName, $ifsc) {
    $encrypted = bank_encrypted(['user_id'=>$uid,'bank_name'=>$bankName,'account_number'=>$accNum,'account_name'=>$accName,'ifsc'=>$ifsc]);
    $p->prepare('UPDATE bank_accounts SET is_default = 0 WHERE user_id = ? AND deleted_at IS NULL')->execute([$uid]);
    $p->prepare('INSERT INTO bank_accounts (user_id, bank_name, account_number, account_name, ifsc, is_default) VALUES (?,?,?,?,?,1)')
      ->execute([$uid, $encrypted['bank_name'], $encrypted['account_number'], $encrypted['account_name'], $encrypted['ifsc']]);
    $id = (int)$p->lastInsertId();
    $s = $p->prepare('SELECT * FROM bank_accounts WHERE id = ?');
    $s->execute([$id]);
    return $s->fetch();
  });
  ok(['bankAccount' => bank_out($row)], 201);
}

function money_bank_delete(string $id): never {
  $u = require_user();
  if (!ctype_digit($id)) fail(404, 'not_found', 'Bank account not found');
  $s = db()->prepare('UPDATE bank_accounts SET deleted_at = UTC_TIMESTAMP(), is_default = 0 WHERE id = ? AND user_id = ? AND deleted_at IS NULL');
  $s->execute([(int)$id, (int)$u['id']]);
  if ($s->rowCount() === 0) fail(404, 'not_found', 'Bank account not found');
  ok(['deleted' => true]);
}

function money_deposits_list(): never {
  $u = require_user();
  $s = db()->prepare('SELECT * FROM deposits WHERE user_id = ? ORDER BY id DESC LIMIT 100');
  $s->execute([(int)$u['id']]);
  ok(['deposits' => array_map('deposit_out', $s->fetchAll())]);
}

function money_deposit_create(): never {
  $u = require_user();
  $uid = (int)$u['id'];
  $b = body();
  $v = new V($b);
  $amount = $v->int('amount', 100, 500000);
  $v->done();

  [$apiBase, $appUrl, $token] = mxpay_urls();
  $orderId = make_ref('DEP');
  $amountPaise = $amount * 100;
  $p = db();
  ensure_wallet($p, $uid);
  $p->prepare("INSERT INTO deposits (order_id, user_id, amount_paise, gateway, status, created_at) VALUES (?, ?, ?, 'mxpay', 'pending', UTC_TIMESTAMP())")
    ->execute([$orderId, $uid, $amountPaise]);

  $callback = "$apiBase/webhooks/mxpay/deposit/$token";
  $pageUrl = "$appUrl/wallet?deposit=$orderId";
  try {
    $res = mxpay_create_order($orderId, (float)$amount, $callback, $pageUrl);
  } catch (Throwable $e) {
    $p->prepare("UPDATE deposits SET status = 'failed' WHERE order_id = ?")->execute([$orderId]);
    throw $e;
  }

  if (($res['status'] ?? false) !== true || empty($res['payment_link'])) {
    $p->prepare("UPDATE deposits SET status = 'failed', raw_callback = ? WHERE order_id = ?")
      ->execute([json_encode($res), $orderId]);
    fail(502, 'gateway_error', user_safe_payment_text((string)($res['message'] ?? '')) ?: 'Could not create payment link. Please try again.');
  }

  $orderNo = is_string($res['orderNo'] ?? null) ? $res['orderNo'] : null;
  $link = (string)$res['payment_link'];
  $p->prepare('UPDATE deposits SET gateway_order_no = ?, payment_link = ? WHERE order_id = ?')
    ->execute([$orderNo, $link, $orderId]);

  $s = $p->prepare('SELECT * FROM deposits WHERE order_id = ?');
  $s->execute([$orderId]);
  ok(['deposit' => deposit_out($s->fetch()), 'paymentLink' => $link], 201);
}

function money_withdrawals_list(): never {
  $u = require_user();
  $uid = (int)$u['id'];
  $s = db()->prepare('SELECT * FROM withdrawals WHERE user_id = ? ORDER BY id DESC LIMIT 100');
  $s->execute([$uid]);
  ok(['withdrawals' => array_map('withdrawal_out', $s->fetchAll())]);
}

function money_withdrawal_create(): never {
  $u = require_user();
  $uid = (int)$u['id'];
  $b = body();
  $v = new V($b);
  $amountPaise = withdrawal_amount($b['amount'] ?? null);
  $bankId = $v->int('bankAccountId', 1, 999999999);
  $key = $v->str('requestKey',16,64,'/^[A-Za-z0-9_-]+$/','Unique request key is required');
  $v->done();
  $expected = is_array($b['quote'] ?? null) ? $b['quote'] : [];
  $row = tx(fn(PDO $p) => withdrawal_submit($p,$uid,$amountPaise,$bankId,$key,$expected));

  ok(['withdrawal' => withdrawal_out($row)], 201);
}

function money_withdrawal_settings(): never {
  require_user();
  ok(['settings'=>withdrawal_settings(db())]);
}

function money_withdrawal_quote(): never {
  require_user();
  ok(['quote'=>withdrawal_quote(withdrawal_amount(body()['amount'] ?? null),withdrawal_settings(db()))]);
}

function money_withdrawal_detail(string $id): never {
  $u = require_user();
  $w = withdrawal_row(db(),$id);
  if ((int)$w['user_id'] !== (int)$u['id']) fail(404,'not_found','Withdrawal not found');
  ok(['withdrawal'=>withdrawal_out($w),'timeline'=>withdrawal_timeline(db(),(int)$w['id'])]);
}

function money_investments_list(): never {
  $u = require_user();
  $uid = (int)$u['id'];
  $p = db();
  $nowTs = (int)$p->query('SELECT UNIX_TIMESTAMP(UTC_TIMESTAMP())')->fetchColumn();
  $s = $p->prepare('SELECT i.*, p.name AS plan_name, p.icon AS plan_icon, p.image_url AS plan_image_url FROM investments i JOIN plans p ON p.id = i.plan_id WHERE i.user_id = ? ORDER BY i.id DESC LIMIT 100');
  $s->execute([$uid]);
  ok([
    'investments' => array_map(fn($r) => investment_out($r, $nowTs), $s->fetchAll()),
    'joiningBonusEligible' => joining_bonus_eligible($p, $uid),
  ]);
}

function money_investment_claim(string $publicId): never {
  $u = require_user();
  $uid = (int)$u['id'];
  if (!preg_match('/^[A-Za-z0-9_-]{3,24}$/', $publicId)) {
    fail(404, 'not_found', 'Investment not found');
  }
  $res = claim_investment_day($uid, $publicId);
  ok([
    'investment' => investment_out($res['investmentRow'], $res['nowTs']),
    'wallet' => wallet_out($res['walletRow']),
    'claimedAmount' => paise_to_inr((int)$res['claimedPaise']),
    'day' => (int)$res['day'],
  ]);
}

function money_investment_create(): never {
  $u = require_user();
  $uid = (int)$u['id'];
  $b = body();
  $v = new V($b);
  $planId = $v->int('planId', 1, 999999999);
  $v->done();

  $invId = make_ref('INV');

  $res = tx(function (PDO $p) use ($uid, $planId, $invId) {
    $ps = $p->prepare("SELECT * FROM plans WHERE id = ? AND status = 'active' AND deleted_at IS NULL");
    $ps->execute([$planId]);
    $plan = $ps->fetch();
    if (!$plan) fail(404, 'not_found', 'Plan not found or inactive');

    $pricePaise = (int)$plan['display_price'] * 100;
    $dailyPaise = (int)$plan['display_daily'] * 100;
    $days = (int)$plan['duration_days'];

    // Resolve inviter before acquiring wallet locks so buyer & referrer locks are always taken in ascending user_id order.
    $referrerId = plan_referral_referrer_for_buyer($p, $uid);
    $walletUserIds = array_values(array_unique($referrerId !== null ? [$uid, $referrerId] : [$uid]));
    sort($walletUserIds, SORT_NUMERIC);
    $lockedWallets = [];
    foreach ($walletUserIds as $wid) {
      $lockedWallets[$wid] = lock_wallet($p, (int)$wid);
    }

    $w = $lockedWallets[$uid];
    $dep = (int)$w['deposit_paise'];
    $wdr = (int)$w['withdrawable_paise'];
    if ($dep + $wdr < $pricePaise) {
      fail(422, 'insufficient_balance', 'Insufficient balance. Add funds to invest in this plan.');
    }

    $fromDep = min($dep, $pricePaise);
    $fromWdr = $pricePaise - $fromDep;
    $newDep = $dep - $fromDep;
    $newWdr = $wdr - $fromWdr;
    $bucket = $fromDep > 0 ? 'deposit' : 'withdrawable';

    $p->prepare('UPDATE wallets SET deposit_paise = ?, withdrawable_paise = ? WHERE user_id = ?')->execute([$newDep, $newWdr, $uid]);
    $p->prepare("INSERT INTO investments (public_id, user_id, plan_id, amount_paise, daily_paise, duration_days, days_credited, status) VALUES (?,?,?,?,?,?,0,'active')")
      ->execute([$invId, $uid, $planId, $pricePaise, $dailyPaise, $days]);
    record_wallet_tx($p, $uid, 'investment', $bucket, 'debit', $pricePaise, $newDep + $newWdr, $invId, 'success', 'Invested in ' . $plan['name']);
    $joiningBonus = award_joining_bonus($p, $uid, $invId);
    $planReferral = award_plan_referral_reward($p, $uid, $plan, $invId, $pricePaise, $referrerId);

    $is = $p->prepare('SELECT i.*, p.name AS plan_name, p.icon AS plan_icon, p.image_url AS plan_image_url FROM investments i JOIN plans p ON p.id = i.plan_id WHERE i.public_id = ?');
    $is->execute([$invId]);
    $ws = $p->prepare('SELECT * FROM wallets WHERE user_id = ?');
    $ws->execute([$uid]);
    return [
      'investment' => investment_out($is->fetch()),
      'wallet' => wallet_out($ws->fetch()),
      'joiningBonus' => $joiningBonus,
      'planReferralAwarded' => (bool)$planReferral['credited'],
    ];
  });

  ok($res, 201);
}

function money_transactions_list(): never {
  $u = require_user();
  $uid = (int)$u['id'];
  $type = is_string($_GET['type'] ?? null) ? strtolower(trim($_GET['type'])) : 'all';
  ok(['transactions' => array_map('tx_out', fetch_user_wallet_transactions(db(), $uid, 100, $type))]);
}

function money_gift_codes_list(): never {
  $u = require_user();
  $s = db()->prepare('SELECT code, title, amount_paise, tx_ref, redeemed_at FROM gift_code_redemptions WHERE user_id = ? ORDER BY redeemed_at DESC, id DESC LIMIT 50');
  $s->execute([(int)$u['id']]);
  $items = array_map(fn($r) => [
    'code' => (string)$r['code'],
    'title' => (string)$r['title'],
    'reward' => paise_to_inr((int)$r['amount_paise']),
    'txRef' => (string)$r['tx_ref'],
    'redeemedAt' => iso_utc($r['redeemed_at'] ?? null),
  ], $s->fetchAll());
  ok(['redemptions' => $items]);
}

function money_gift_code_redeem(): never {
  $u = require_user();
  $b = body();
  $v = new V($b);
  $code = $v->str('code', 1, 64, null, 'Enter a gift code');
  $v->done();
  $res = tx(fn(PDO $p) => redeem_gift_code($p, (int)$u['id'], $code));
  ok($res);
}

