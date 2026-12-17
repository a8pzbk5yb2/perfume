# Plan-Wise Referral Reward System — Design Specification

**Date:** 2026-12-06  
**Status:** Draft (Pending User Approval)  
**Branch Target:** `main`  
**Selected Architecture:** Approach A — Dedicated normalized plan-referral schema + transactional backend reward engine + Admin/User dashboards and config UI

---

## 1. Goals & Requirements

Add a plan-wise direct referral reward system across Admin configuration, transactional backend purchase processing, Admin analytics dashboard, and User `/team` dashboard:

1. **Admin Configuration:**
   - Display all available investment plans with independent `1st`, `2nd`, and `3rd` referral reward amounts per plan.
   - Enable or disable referral rewards per individual plan at any time.
   - Edit reward amounts per plan at any time without mutating historical already-credited awards.
2. **Backend Transactional Reward Rules:**
   - Credited **only** when the invited user completes their **first successful investment** (`investments.status = 'active'` inside `money_investment_create()`, with zero prior successful `'active'`/`'completed'` investments).
   - Reward amount depends on the **investment plan** purchased by the invited user (`plan_id`) and the referrer's current position (`1`, `2`, `3`) in today's cycle for that plan.
   - Maintain a **separate daily referral reward cycle per `(referrer_user_id, plan_id, reward_date)`**.
   - Cycle repeats every 3 eligible referrals: `1st → 2nd → 3rd → reset (1st, 2nd, 3rd...)`.
   - Daily cycle resets automatically at **midnight (`00:00:00` `Asia/Kolkata` / IST)**.
   - At most **one** referral reward is ever credited per invited user globally (`referred_user_id`).
   - Prevent duplicate wallet credits under concurrent purchases, retries, or replays using database transactions, `FOR UPDATE` row locks, sorted wallet lock ordering, and unique constraints.
   - Failed, pending, cancelled, or zero-amount investments are **never** eligible.
3. **Dashboards & Credit Destination:**
   - Reward credits directly into the referrer's **Withdrawable wallet** (`wallets.withdrawable_paise`, `wallets.total_earned_paise`) and records a `wallet_transactions` ledger entry (`type = 'referral'`, `bucket = 'withdrawable'`, `direction = 'credit'`).
   - **Admin Referrals (`/admin/referrals`):** Live platform-wide plan-wise referral rewards dashboard + inline per-plan configuration matrix (plus plan dialog fields in `/admin/plans`).
   - **User Team (`/team`):** User-specific plan-wise reward schedule (`1st / 2nd / 3rd`), today's eligible referrals per plan, completed cycles, next position reward, and total earnings.
   - **Migration Default:** After applying `015_plan_referral_rewards.sql`, all existing plans start **disabled (`enabled = 0`, `0 / 0 / 0`)** until explicitly configured and enabled by Admin. Historical investments and past referrals are never rewritten retroactively.

---

## 2. Database Schema (`backend/database/migrations/015_plan_referral_rewards.sql`)

Leave unused legacy `010_daily_invite_task.sql` untouched to avoid destructive `ALTER TABLE` PK/FK changes on live MySQL. Add three dedicated InnoDB tables (`utf8mb4`):

### 2.1 `plan_referral_rewards` (Per-plan admin configuration)
| Column | Type | Constraints / Notes |
|---|---|---|
| `plan_id` | `INT UNSIGNED` | `PRIMARY KEY`, `FOREIGN KEY (plan_id) REFERENCES plans(id) ON DELETE CASCADE` |
| `enabled` | `TINYINT(1)` | `NOT NULL DEFAULT 0` |
| `reward_1_paise` | `BIGINT UNSIGNED` | `NOT NULL DEFAULT 0` |
| `reward_2_paise` | `BIGINT UNSIGNED` | `NOT NULL DEFAULT 0` |
| `reward_3_paise` | `BIGINT UNSIGNED` | `NOT NULL DEFAULT 0` |
| `updated_by_admin_id` | `INT UNSIGNED` | `NULL` |
| `created_at` | `DATETIME` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` |
| `updated_at` | `DATETIME` | `NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP` |

Seed existing non-deleted plans on migration with disabled zeroed defaults:
```sql
INSERT IGNORE INTO plan_referral_rewards (plan_id, enabled, reward_1_paise, reward_2_paise, reward_3_paise)
SELECT id, 0, 0, 0, 0 FROM plans WHERE deleted_at IS NULL;
```

### 2.2 `plan_referral_progress` (Daily IST cycle state per `(referrer, plan, date)`)
| Column | Type | Constraints / Notes |
|---|---|---|
| `referrer_user_id` | `INT UNSIGNED` | `NOT NULL`, `FOREIGN KEY REFERENCES users(id) ON DELETE CASCADE` |
| `plan_id` | `INT UNSIGNED` | `NOT NULL`, `FOREIGN KEY REFERENCES plans(id) ON DELETE CASCADE` |
| `reward_date` | `DATE` | `NOT NULL` (IST calendar date `YYYY-MM-DD`) |
| `eligible_count` | `INT UNSIGNED` | `NOT NULL DEFAULT 0` |
| `completed_cycles` | `INT UNSIGNED` | `NOT NULL DEFAULT 0` (`FLOOR(eligible_count / 3)`) |
| `total_reward_paise` | `BIGINT UNSIGNED` | `NOT NULL DEFAULT 0` |
| `created_at` | `DATETIME` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` |
| `updated_at` | `DATETIME` | `NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP` |

- `PRIMARY KEY (referrer_user_id, plan_id, reward_date)`
- `KEY idx_plan_ref_progress_plan_date (plan_id, reward_date)`

### 2.3 `plan_referral_awards` (Immutable audit ledger + uniqueness enforcement)
| Column | Type | Constraints / Notes |
|---|---|---|
| `id` | `BIGINT UNSIGNED` | `AUTO_INCREMENT PRIMARY KEY` |
| `referrer_user_id` | `INT UNSIGNED` | `NOT NULL`, `FOREIGN KEY REFERENCES users(id) ON DELETE CASCADE` |
| `referred_user_id` | `INT UNSIGNED` | `NOT NULL`, `FOREIGN KEY REFERENCES users(id) ON DELETE CASCADE` |
| `plan_id` | `INT UNSIGNED` | `NOT NULL`, `FOREIGN KEY REFERENCES plans(id) ON DELETE RESTRICT` |
| `investment_public_id` | `VARCHAR(32)` | `NOT NULL` |
| `reward_date` | `DATE` | `NOT NULL` (`Asia/Kolkata` date at investment creation) |
| `cycle_number` | `INT UNSIGNED` | `NOT NULL` (`1, 2, 3, ...`) |
| `position_in_cycle` | `TINYINT UNSIGNED` | `NOT NULL` (`1`, `2`, or `3`; `CHECK (position_in_cycle IN (1, 2, 3))`) |
| `reward_paise` | `BIGINT UNSIGNED` | `NOT NULL` (`> 0`) |
| `created_at` | `DATETIME` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` |

Unique & query indexes:
- `UNIQUE KEY uq_plan_ref_award_referred (referred_user_id)` — enforces Condition 6 (at most one reward per invited user).
- `UNIQUE KEY uq_plan_ref_award_inv (investment_public_id)` — prevents duplicate credit for the same investment.
- `UNIQUE KEY uq_plan_ref_award_slot (referrer_user_id, plan_id, reward_date, cycle_number, position_in_cycle)` — guarantees only one award per cycle slot.
- `KEY idx_plan_ref_award_referrer_date (referrer_user_id, reward_date, plan_id)` — powers fast `/me/referrals` and `/admin/referrals` grouped queries.
- `KEY idx_plan_ref_award_plan_date (plan_id, reward_date, id)` — powers fast plan breakdown and recent awards.

---

## 3. Backend Architecture & Transactional Engine

### 3.1 New Service: `backend/api/v1/services/plan-referral-rewards.php`
Loaded automatically by `index.php` (`services/*.php`) AND required via `require_once __DIR__ . '/plan-referral-rewards.php';` in `ledger.php` so CLI tests requiring `ledger.php` load it cleanly.

#### Pure Helper Functions (Unit-Testable without DB)
- `plan_referral_ist_date(?DateTimeImmutable $now = null): string`  
  Returns `'Y-m-d'` in `new DateTimeZone('Asia/Kolkata')`. Passing explicit `$now` allows deterministic midnight boundary testing (`23:59:59 IST` vs `00:00:00 IST`).
- `plan_referral_next_slot(int $eligibleCount): array`  
  Given non-negative `$eligibleCount` for `(referrer, plan, istDate)`:
  - `cycleNumber = intdiv($eligibleCount, 3) + 1`
  - `positionInCycle = ($eligibleCount % 3) + 1` (always `1`, `2`, or `3`)
  - `completedCyclesAfter = intdiv($eligibleCount + 1, 3)`
- `plan_referral_eligible_for_purchase(int $referrerId, int $buyerId, int $successfulInvCount, string $investmentStatus, int $amountPaise, bool $alreadyAwarded, bool $planEnabled, int $tierPaise): bool`  
  Returns `true` **only** when:
  1. `$referrerId > 0 && $referrerId !== $buyerId`
  2. `$successfulInvCount === 1`
  3. `$investmentStatus === 'active'`
  4. `$amountPaise > 0`
  5. `!$alreadyAwarded`
  6. `$planEnabled === true`
  7. `$tierPaise > 0`
- `plan_referral_tier_paise(array $configRow, int $positionInCycle): int`  
  Maps position `1 → reward_1_paise`, `2 → reward_2_paise`, `3 → reward_3_paise`.

#### Transactional Award Function: `award_plan_referral_reward(...)`
Called exclusively inside `MoneyController::money_investment_create()`'s DB transaction (`tx(function (PDO $p) ...)`):

**Deadlock-Safe Locking Protocol in `money_investment_create()`:**
1. Validate `$plan` (`status = 'active' AND deleted_at IS NULL`).
2. Read inviter BEFORE locking any wallet:
   ```sql
   SELECT referrer_user_id FROM referrals WHERE referred_user_id = ? LIMIT 1
   ```
   Wait: check that `$referrerId > 0 && $referrerId !== $uid`, and check that the referrer user exists (`SELECT id FROM users WHERE id = ? AND deleted_at IS NULL LIMIT 1`).
3. Determine `$walletUserIds`: `[$uid]` if no active inviter exists, otherwise `sort([$uid, $referrerId], SORT_NUMERIC)` unique ascending. Lock each wallet in ascending `user_id` order via `lock_wallet($p, $wid)`. Keep locked wallet rows in a map `$lockedWallets[$wid]`.
4. Debit buyer `$uid`'s wallet, insert `investments` row with `status = 'active'`, record buyer `'investment'` debit transaction (`$uid`), and run `award_joining_bonus($p, $uid, $invId)`.
5. If `$referrerId` is eligible (`$referrerId > 0 && $referrerId !== $uid` and referrer user not deleted):
   - Verify buyer's successful investment count inside the transaction:
     ```sql
     SELECT COUNT(*) FROM investments
     WHERE user_id = ? AND status IN ('active', 'completed') AND amount_paise > 0
     ```
     Must equal `1` (the just-inserted `'active'` row). Note: because unreferred users skip steps below immediately at step 2/5 without querying `plan_referral_*` tables, `joining_bonus_test.php` (which runs on a minimal schema without `015`) continues to pass unmodified.
   - Verify current investment row status is `'active'` and `$pricePaise > 0`.
   - Lock and read plan referral configuration:
     ```sql
     SELECT enabled, reward_1_paise, reward_2_paise, reward_3_paise
     FROM plan_referral_rewards WHERE plan_id = ? LIMIT 1 FOR UPDATE
     ```
     If missing or `(int)$cfg['enabled'] !== 1`, return `['credited' => false]` without incrementing progress.
   - Check prior award guard (`SELECT 1 FROM plan_referral_awards WHERE referred_user_id = ? LIMIT 1`, without `FOR UPDATE` so concurrent different buyers incur no gap lock, since buyer `$uid`'s locked wallet already serializes all purchases for `$uid`). If found, return `['credited' => false]`.
   - Compute `$rewardDate = plan_referral_ist_date()`.
   - Upsert & lock `(referrer_user_id, plan_id, reward_date)` row in `plan_referral_progress`:
     ```sql
     INSERT IGNORE INTO plan_referral_progress
       (referrer_user_id, plan_id, reward_date, eligible_count, completed_cycles, total_reward_paise)
     VALUES (?, ?, ?, 0, 0, 0)
     ```
     followed by `SELECT eligible_count, completed_cycles, total_reward_paise FROM plan_referral_progress WHERE referrer_user_id = ? AND plan_id = ? AND reward_date = ? FOR UPDATE`.
   - Compute `$cycleNumber`, `$positionInCycle`, `$nextEligibleCount = $eligibleCount + 1`, `$nextCompletedCycles = intdiv($nextEligibleCount, 3)`, and `$rewardPaise = plan_referral_tier_paise($cfg, $positionInCycle)`. If `$rewardPaise <= 0`, return `['credited' => false]`.
   - Insert audit row with `INSERT IGNORE`:
     ```sql
     INSERT IGNORE INTO plan_referral_awards
       (referrer_user_id, referred_user_id, plan_id, investment_public_id, reward_date, cycle_number, position_in_cycle, reward_paise)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ```
     Check `$stmt->rowCount() === 1`; if `0`, return `['credited' => false]` without incrementing progress or crediting wallet (idempotent duplicate protection).
   - Advance `plan_referral_progress` using PHP-computed integer counts:
     ```sql
     UPDATE plan_referral_progress
     SET eligible_count = ?, completed_cycles = ?, total_reward_paise = total_reward_paise + ?
     WHERE referrer_user_id = ? AND plan_id = ? AND reward_date = ?
     ```
   - Sync `referrals` audit fields without overwriting any non-zero legacy row:
     ```sql
     UPDATE referrals
     SET reward_paise = ?, reward_credited_at = COALESCE(reward_credited_at, UTC_TIMESTAMP())
     WHERE referred_user_id = ? AND reward_paise = 0
     ```
   - Credit referrer's already-locked wallet (`$refWallet = lock_wallet($p, $referrerId)` — already acquired in sorted order in step 3):
     - `withdrawable_paise = $refWallet['withdrawable_paise'] + $rewardPaise`
     - `total_earned_paise = $refWallet['total_earned_paise'] + $rewardPaise`
     - `record_wallet_tx($p, $referrerId, 'referral', 'withdrawable', 'credit', $rewardPaise, $newRefDep + $newRefWdr, $invId, 'success', $note)`
       where `$note` does NOT start with `'Level [BCD]'` (e.g. `"Plan referral reward ($planName • {$positionInCycle}/3) from $buyerPublicId"`), so `ledger.php::referral_history_label()` classifies it as `'Referral Bonus'`, while `DAILY_INCOME_TX_TYPES` automatically counts it toward today's income and transaction history.

### 3.2 Config & Read Query Helpers (`plan-referral-rewards.php`)
- `plan_referral_config_map(PDO $p): array` — returns `[planId => ['enabled' => bool, 'reward1' => int, 'reward2' => int, 'reward3' => int]]`.
- `plan_referral_upsert_config(PDO $p, int $planId, array $input, ?int $adminId = null): array` — validates & upserts `plan_referral_rewards` (`enabled`, `reward_1_paise`, `reward_2_paise`, `reward_3_paise`).
- `plan_referral_admin_dashboard(PDO $p): array` — returns `todayDate`, `summary`, per-plan grouped `plans` stats + config, and `recentAwards` (latest 50).
- `plan_referral_user_dashboard(PDO $p, int $userId): array` — returns user-scoped `summary` and per-plan `planReferrals` list (all active plans with `enabled = true` PLUS any plan where `$userId` already has `eligible_count > 0` or historical `plan_referral_awards` earnings), sorted by `plans.sort_order ASC, plans.id ASC`.

---

## 4. API Contracts & Validation

### 4.1 Admin Plan Routes (`AdminContentController.php` & `admin.routes.php`)
- **`GET /admin/plans`**  
  Each item from `plan_out()` includes:
  ```json
  "referralRewards": {
    "enabled": false,
    "reward1": 0,
    "reward2": 0,
    "reward3": 0
  }
  ```
- **`POST /admin/plans`** & **`PUT /admin/plans/{id}`**  
  When creating a plan or performing a full plan update (non-status-only payload):
  - Optionally accepts `referralRewards: { enabled: bool, reward1: int, reward2: int, reward3: int }`.
  - Wrapped in `tx(...)` so `plans` and `plan_referral_rewards` save atomically and record `admin_log(...)`.
  - When `POST /admin/plans` omits `referralRewards`, inserts default disabled row (`enabled = 0, 0, 0, 0`).
  - Status-only toggle (`{ "status": "active" | "inactive" }` on `PUT /admin/plans/{id}`) preserves existing `plan_referral_rewards` untouched.
- **`PUT /admin/plan-referrals/{id}`** *(New route in `admin.routes.php`)*  
  Dedicated inline update endpoint for Admin Referrals configuration matrix:
  - Body: `{ "enabled": bool, "reward1": int, "reward2": int, "reward3": int }` (INR whole integers).
  - Validates `$id` is an active/inactive non-deleted plan (`404 not_found` otherwise).
  - Validation rules:
    - `reward1`, `reward2`, `reward3` must be integers `0..1000000` (₹0 to ₹10,00,000).
    - If `enabled === true`, **all three** (`reward1`, `reward2`, `reward3`) must be `>= 1` (`422 validation` with flat field error keys `reward1`, `reward2`, `reward3` across both `/admin/plan-referrals/{id}` and `/admin/plans`).
    - Allows `enabled === false` with `>= 0` amounts so admins can pause referral rewards for a plan while retaining previously entered tier amounts.
  - Writes `plan_referral_rewards`, logs `admin_log($a, 'plan_referral_update', 'plan', (string)$planId, [...])`, and returns `{ "planReferral": ... }`.

### 4.2 Admin Referrals Route (`GET /admin/referrals`)
Preserves existing `codes`, `referrals`, `topReferrers`, `weekly`, `stats`, and adds:
```json
"planReferralRewards": {
  "todayDate": "2026-12-06",
  "summary": {
    "todayEligibleReferrals": 0,
    "todayCompletedCycles": 0,
    "todayRewardEarnings": 0,
    "totalEligibleReferrals": 0,
    "totalCompletedCycles": 0,
    "totalRewardEarnings": 0,
    "enabledPlansCount": 0
  },
  "plans": [
    {
      "planId": "1",
      "planName": "Basic Plan",
      "planStatus": "active",
      "planPrice": 100,
      "enabled": true,
      "reward1": 50,
      "reward2": 75,
      "reward3": 100,
      "todayEligibleReferrals": 4,
      "todayCompletedCycles": 1,
      "todayEarnings": 275,
      "totalEligibleReferrals": 12,
      "totalCompletedCycles": 3,
      "totalEarnings": 900
    }
  ],
  "recentAwards": []
}
```

### 4.3 User Referrals Route (`GET /me/referrals`)
Preserves existing `inviteCode`, `commissionEarned`, `commissionByLevel`, `membersByLevel`, `downline`, `teamIncome`, `invitedBy`, `bonusEarned`, `referrals` (and note: `bonusEarned` + `referrals[].earned` automatically stay accurate because `award_plan_referral_reward()` updates `referrals.reward_paise`), and adds:
```json
"planReferralSummary": {
  "todayDate": "2026-12-06",
  "todayEligibleReferrals": 0,
  "todayCompletedCycles": 0,
  "todayEarnings": 0,
  "totalEligibleReferrals": 0,
  "totalCompletedCycles": 0,
  "totalEarnings": 0
},
"planReferrals": [
  {
    "planId": "1",
    "planName": "Basic Plan",
    "planPrice": 100,
    "enabled": true,
    "reward1": 50,
    "reward2": 75,
    "reward3": 100,
    "todayEligibleReferrals": 4,
    "todayCompletedCycles": 1,
    "currentCycleCount": 1,
    "nextPosition": 2,
    "nextReward": 75,
    "todayEarnings": 275,
    "totalEligibleReferrals": 7,
    "totalCompletedCycles": 2,
    "totalEarnings": 500
  }
]
```
Note: `/me/referrals` is **strictly read-only** — it never grants rewards.

---

## 5. Frontend Architecture & UI Changes

### 5.1 API Client (`src/lib/api.ts`) & Demo Store (`src/lib/demo-store.tsx`)
- Extend `ApiPlan` with `referralRewards?: { enabled: boolean; reward1: number; reward2: number; reward3: number }`.
- Extend `ApiAdminReferrals` with `planReferralRewards` matching Section 4.2.
- Extend `ApiReferrals` with `planReferralSummary` and `planReferrals` matching Section 4.3.
- Add `api.adminUpdatePlanReferrals(planId, body)` calling `PUT /admin/plan-referrals/${planId}` and invalidate `['admin', 'referrals']`, `['admin', 'plans']`, `['referrals']`.
- Extend `DemoStore` (`src/lib/demo-store.tsx`) so Admin `/admin/plans`, Admin `/admin/referrals`, and User `/team` share live in-memory state in Demo mode (including `updatePlanReferralConfig` and simulated IST daily cycle tracking when demo purchases happen).

### 5.2 Admin Referrals Page (`src/routes/admin.referrals.tsx`)
1. Replace the misleading `"Demo Rewards Shown"` stat card with live Plan-Wise Referral Reward KPI cards:
   - **Today's Eligible Referrals** (IST date label)
   - **Today's Completed Cycles**
   - **Today's Reward Payouts** (`₹...`)
   - **Total Plan Referral Earnings** (`₹...` across all plans, plus enabled plans count)
2. **Plan-Wise Referral Reward Configuration & Breakdown Table/Cards:**
   - Displays every plan (`Plan Name`, `Price`, `Plan Status`), `Enabled` Switch, editable numeric inputs for `1st Referral (₹)`, `2nd Referral (₹)`, `3rd Referral (₹)`, `Save` button (with dirty/validation indicator + inline field errors), and grouped metrics: `Today's Eligible`, `Completed Cycles`, `Today's / Total Earnings`.
   - Clear responsive mobile card layout (`md:hidden`) and desktop table (`hidden md:table`), matching existing admin UI conventions.
3. **Recent Plan Referral Awards Log:**
   - Compact list/table showing `Referrer`, `Invited User`, `Plan`, `Cycle #` + `Slot (1/3, 2/3, 3/3)`, `Reward Amount`, and `IST Date / Time`.
4. Keep existing sections (`Weekly Referral Summary`, `Invitation Codes`, `Top Referrers`, and `Referral Relationships` table, updating the `Reward` column to read live `planReferral` / `referrals.reward` values in API mode).

### 5.3 Admin Plans Page (`src/routes/admin.plans.tsx`)
- Extend `PlanForm` dialog (`Create Plan` / `Edit Plan`) with a **Referral Rewards (1st / 2nd / 3rd)** section:
  - Toggle switch: `Enable Referral Rewards`
  - 3 numeric inputs: `1st Referral (₹)`, `2nd Referral (₹)`, `3rd Referral (₹)`
  - Client-side validation matching backend rules (`>= 1` per tier when enabled).
- Show a compact `Referral: ₹50 / ₹75 / ₹100` (or `Referral Off`) pill on each plan card/row so admins see settings from `/admin/plans` too.

### 5.4 User Team Page (`src/routes/team.tsx`)
- Replace the static hardcoded `"Get ₹100 + ₹150 + ₹200 Daily!"` copy with live **Plan-Wise Referral Rewards**:
  - Summary KPI strip (`Today's Eligible Referrals`, `Completed Cycles`, `Total Referral Earnings`) scoped strictly to the signed-in user and current `Asia/Kolkata` day (`00:00 IST` reset).
  - Per-plan cards showing:
    - Plan name & price (`₹...`)
    - `1st`, `2nd`, `3rd` reward badges (`₹50 • ₹75 • ₹100`)
    - Today's cycle meter (`0/3`, `1/3`, `2/3` with highlighted next tier reward) + completed cycles today/total
    - User's earnings earned from that plan (`Today ₹... • Total ₹...`)
  - Clean informative fallback message if admin currently has no referral-enabled plans (`"Plan referral rewards are not active right now. Daily Level B/C/D commissions remain active."`).

---

## 6. Error Handling & Edge-Case Invariants

1. **Non-first purchase:** Buyer already has >= 1 `'active'` or `'completed'` investment -> skip plan referral reward cleanly; buyer's purchase still succeeds.
2. **Failed / pending / cancelled / zero-amount investment:** Never qualifies for referral rewards and never advances cycle progress. However, if an earlier attempt rolled back or remained `'pending'`/`'failed'`/`'cancelled'` and a subsequent purchase completes (`'active'`), that first `'active'` investment counts as the user's first successful investment.
3. **Unreferred user or deleted referrer:** Skips reward cleanly without blocking buyer's purchase.
4. **Plan disabled after config (`enabled = 0`):** Skips reward AND does not increment `plan_referral_progress` or write `plan_referral_awards` (so invited user could only miss that plan; Condition 1 ensures a subsequent purchase is no longer their first successful investment).
5. **Concurrent purchases for the same `(referrer, plan, istDate)`:** Row lock on `plan_referral_progress` serializes slot assignment cleanly (`1st` and `2nd` sequentially); unique constraint `uq_plan_ref_award_referred` + sorted wallet lock order prevent duplicate payouts or InnoDB deadlocks.
6. **Midnight reset (`Asia/Kolkata`):** `23:59:59 IST` writes `reward_date = day D`; `00:00:00 IST` writes `reward_date = day D+1` cleanly with fresh `eligible_count = 0` (`1st` referral of Cycle 1).
7. **Admin edits reward amounts mid-day:** New awards immediately use updated amounts; existing `plan_referral_awards` rows and `total_reward_paise` keep historical rupee values accurately.

---

## 7. Verification Plan

1. **PHP Unit & Integration Tests (`backend/tests/plan_referral_rewards_test.php`):**
   - Pure unit assertions (runnable without DB):
     - IST date calculation across UTC boundary (`18:29:59 UTC` = day D IST, `18:30:00 UTC` = day D+1 IST).
     - Cycle slot transitions (`0→(1,1)`, `1→(1,2)`, `2→(1,3)`, `3→(2,1)`, `4→(2,2)`, `5→(2,3)`, `6→(3,1)`).
     - Eligibility rules: first active > 0 purchase only; rejects second investment, `pending`, `failed`, `cancelled`, zero amount, self-referral, already-awarded buyer, disabled plan, zero tier.
     - Tier mapping (`reward_1_paise`, `reward_2_paise`, `reward_3_paise`) per plan.
   - MySQL (`--with-db`) end-to-end integration tests:
     - Configure Basic (`50/75/100`), Silver (`100/150/200`), Disabled Plan (`enabled=0`).
     - 4 invited users buy Basic Plan on IST Day 1 -> verify referrer wallet receives `50 + 75 + 100 + 50 = ₹275`, `completed_cycles = 1`, `eligible_count = 4`, `4` `'referral'` ledger rows, `4` synced `referrals.reward_paise` rows.
     - Another invited user buys Silver Plan on the same IST Day 1 -> independent Silver cycle starts at `1st` (`₹100`) without affecting Basic cycle!
     - Re-purchase by an already-rewarded invited user -> zero duplicate reward.
     - Same invited user trying to qualify twice across plans -> `uq_plan_ref_award_referred` prevents second reward.
     - Failed investment (insufficient funds) -> zero reward, cycle unchanged.
     - Disabled plan purchase by a new invited user -> zero reward, cycle unchanged.
     - Admin reads `plan_referral_admin_dashboard()` and user reads `plan_referral_user_dashboard()` -> verify exact grouped counts, cycles, and totals match DB ledger.
2. **Existing PHP Regression Checks:**
   - `php -l` across all modified/added PHP files.
   - `php backend/tests/joining_bonus_test.php` (ensuring unmodified `joining_bonus_test.php` passes 100%).
   - Run all pure PHP CLI tests in `backend/tests/` plus `--with-db` where MySQL test server is available.
3. **Frontend TypeScript, Unit Tests, Lint & Build:**
   - Vitest unit tests covering cycle display helpers / admin validation / demo-store plan-wise referral reward logic (`npm test`).
   - `npx tsc --noEmit`
   - `npm run lint`
   - `npm run build`
