# Plan-Wise Referral Reward System Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a configurable per-plan 1st/2nd/3rd daily referral reward engine in PHP + MySQL with transactional deadlock-safe wallet payouts, Admin configuration & analytics (`/admin/referrals`, `/admin/plans`), and User `/team` cycle progress tracking.

**Architecture:** Dedicated normalized MySQL tables (`015_plan_referral_rewards.sql`) store per-plan reward tiers/toggles (`plan_referral_rewards`), daily `Asia/Kolkata` cycle counters per `(referrer_user_id, plan_id, reward_date)` (`plan_referral_progress`), and immutable unique award audits (`plan_referral_awards`). Rewards execute strictly inside `MoneyController::money_investment_create()`'s purchase transaction using ascending sorted wallet locks, incrementing cycle slots `1 → 2 → 3 → reset` only on an invited user's first successful `'active'` investment, while Admin and User React views expose live grouped stats and inline configuration.

**Tech Stack:** PHP 8.2+ (PDO MySQL, CLI test harness), MySQL 8 / MariaDB (`InnoDB`), TypeScript, React 19, TanStack Router & Query, Tailwind CSS + shadcn/ui (`Switch`, `Input`, `Button`, `Dialog`), Vitest + React Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-06-plan-wise-referral-rewards-design.md`

## Global Constraints

- **First Successful Investment Only:** Credited exclusively when the invited user completes their first successful `'active'` investment (`amount_paise > 0`), with `COUNT(*) === 1` across `investments.status IN ('active', 'completed') AND amount_paise > 0`.
- **No Unsuccessful Eligibility:** `failed`, `pending`, `cancelled`, or zero-amount investments never earn rewards and never advance cycle progress.
- **One Reward Per Invited User:** At most one referral reward per `referred_user_id` globally across all plans and days (`UNIQUE KEY uq_plan_ref_award_referred`).
- **Cycle Rules:** Separate daily cycle per `(referrer_user_id, plan_id, reward_date)`; cycle repeats `1st → 2nd → 3rd → reset`; resets at midnight (`00:00:00 Asia/Kolkata`).
- **Deadlock & Duplicate Safety:** Lock `[buyerUserId, referrerUserId]` wallets in strictly ascending numeric `user_id` order BEFORE debiting/crediting, lock `plan_referral_progress` row with `FOR UPDATE`, insert `plan_referral_awards` via `INSERT IGNORE` + `rowCount() === 1`, and keep read endpoints (`/me/referrals`, `/admin/referrals`) strictly read-only.
- **Credit Destination:** Credit referrer's `wallets.withdrawable_paise` + `wallets.total_earned_paise`, log `wallet_transactions` (`type = 'referral'`, `bucket = 'withdrawable'`, `direction = 'credit'`), and sync `referrals.reward_paise`.
- **Migration Default & Safety:** Existing plans start disabled (`enabled = 0, 0, 0, 0`) after `015_plan_referral_rewards.sql` with zero retroactive history rewrite.
- **Git & Secrets Hygiene:** Never stage or commit `backend/api/v1/.htaccess`, `docs/withdrawal-user-messages.md`, or `backend/private/config.php`.

---

## File Structure

| File | Responsibility |
|---|---|
| `backend/database/migrations/015_plan_referral_rewards.sql` | Create `plan_referral_rewards`, `plan_referral_progress`, `plan_referral_awards` and seed disabled defaults for existing plans. |
| `backend/api/v1/services/plan-referral-rewards.php` | Pure cycle/eligibility helpers, transactional `award_plan_referral_reward()`, config upsert/validation, and Admin/User dashboard aggregators. |
| `backend/api/v1/services/ledger.php` | Load `plan-referral-rewards.php` cleanly alongside `joining-bonus.php`. |
| `backend/api/v1/controllers/MoneyController.php` | Acquire sorted `[buyer, referrer]` wallet locks and trigger `award_plan_referral_reward()` inside `money_investment_create()`. |
| `backend/api/v1/controllers/UserController.php` | Hydrate `referralRewards` in `plan_out()`, join `plan_referral_rewards` in plan queries, and attach `planReferralSummary` + `planReferrals` to `user_referrals()`. |
| `backend/api/v1/controllers/AdminContentController.php` | Persist `referralRewards` in plan create/update, add `admin_plan_referral_update()`, and enrich `admin_referrals()` with grouped plan stats & live referral rewards. |
| `backend/api/v1/controllers/admin.routes.php` | Register `PUT /admin/plan-referrals/{id}`. |
| `backend/tests/plan_referral_rewards_test.php` | PHP unit + optional `--with-db` integration tests covering all 8 reward conditions, concurrency-safe uniqueness, and dashboards. |
| `src/lib/plan-referral-rewards.ts` | Client-side validation helper, `1st`/`2nd`/`3rd` badge labels, cycle slot helpers, and IST date formatting. |
| `src/lib/api.ts` | TypeScript types (`ApiPlan.referralRewards`, `ApiAdminReferrals.planReferralRewards`, `ApiReferrals.planReferrals`), `adminUpdatePlanReferrals()`, and query invalidation helper. |
| `src/lib/demo-store.tsx` | Shared demo-state `referralRewards`, `updatePlanReferralConfig`, and live demo referral reward tracking across `/admin/*` and `/team`. |
| `src/routes/admin.plans.tsx` | Add Referral Rewards toggle & 1st/2nd/3rd fields in `PlanForm`, pill preview in cards/table, and query invalidation. |
| `src/routes/admin.referrals.tsx` | Replace demo-only card with live Plan-Wise Referral KPI cards, inline per-plan config + stats matrix, and recent awards log. |
| `src/routes/team.tsx` | Replace static `₹100 + ₹150 + ₹200` promo box with dynamic user-scoped plan-wise rewards, today's cycle meter, completed cycles, and total earnings. |
| `src/test/plan-referral-rewards.test.ts` | Vitest unit tests for validation and cycle helpers. |
| `src/test/admin-plan-referrals.test.tsx` | Vitest RTL tests for `/admin/referrals` matrix configuration & grouped metrics. |
| `src/test/team-plan-referrals.test.tsx` | Vitest RTL tests for `/team` plan-wise reward cards, cycle reset state, and empty fallback. |

---

### Task 1: Database Migration `015_plan_referral_rewards.sql` & Pure PHP Domain Helpers

**Files:**
- Create: `backend/database/migrations/015_plan_referral_rewards.sql`
- Create: `backend/api/v1/services/plan-referral-rewards.php`
- Modify: `backend/api/v1/services/ledger.php:1-10`
- Test: `backend/tests/plan_referral_rewards_test.php`

**Interfaces:**
- Consumes: `db()`, `tx()`, `V`, `paise_to_inr()` from existing PHP helpers/services
- Produces in `plan-referral-rewards.php`:
  - `plan_referral_ist_date(?DateTimeImmutable $now = null): string`
  - `plan_referral_next_slot(int $eligibleCount): array` returning `['cycleNumber' => int, 'positionInCycle' => int, 'completedCyclesAfter' => int]`
  - `plan_referral_tier_paise(array $configRow, int $positionInCycle): int`
  - `plan_referral_eligible_for_purchase(int $referrerId, int $buyerId, int $successfulInvCount, string $investmentStatus, int $amountPaise, bool $alreadyAwarded, bool $planEnabled, int $tierPaise): bool`
  - `plan_referral_validate_input(array $in): array` returning `['enabled' => bool, 'reward1Paise' => int, 'reward2Paise' => int, 'reward3Paise' => int, 'errors' => array<string, string>]`

- [ ] **Step 1: Write the failing PHP unit test file for pure helpers**

Create `backend/tests/plan_referral_rewards_test.php`:

```php
<?php
declare(strict_types=1);
if (PHP_SAPI !== 'cli') exit;

require dirname(__DIR__) . '/api/v1/services/ledger.php';

$passed = 0;
function check(bool $ok, string $rule): void {
  global $passed;
  if (!$ok) throw new RuntimeException($rule);
  $passed++;
}

// 1. IST midnight rollover around 18:29:59Z / 18:30:00Z
$beforeMidnightIst = new DateTimeImmutable('2026-12-06 18:29:59', new DateTimeZone('UTC'));
$atMidnightIst = new DateTimeImmutable('2026-12-06 18:30:00', new DateTimeZone('UTC'));
check(plan_referral_ist_date($beforeMidnightIst) === '2026-12-06', '23:59:59 IST stays on 2026-12-06');
check(plan_referral_ist_date($atMidnightIst) === '2026-12-07', '00:00:00 IST advances to 2026-12-07');

// 2. Cycle transitions: 1 -> 2 -> 3 -> reset (1, 2, 3...)
$slot0 = plan_referral_next_slot(0);
$slot1 = plan_referral_next_slot(1);
$slot2 = plan_referral_next_slot(2);
$slot3 = plan_referral_next_slot(3);
$slot5 = plan_referral_next_slot(5);
check($slot0 === ['cycleNumber' => 1, 'positionInCycle' => 1, 'completedCyclesAfter' => 0], '0 eligible -> Cycle 1 Pos 1');
check($slot1 === ['cycleNumber' => 1, 'positionInCycle' => 2, 'completedCyclesAfter' => 0], '1 eligible -> Cycle 1 Pos 2');
check($slot2 === ['cycleNumber' => 1, 'positionInCycle' => 3, 'completedCyclesAfter' => 1], '2 eligible -> Cycle 1 Pos 3 + completes cycle 1');
check($slot3 === ['cycleNumber' => 2, 'positionInCycle' => 1, 'completedCyclesAfter' => 1], '3 eligible -> resets to Cycle 2 Pos 1');
check($slot5 === ['cycleNumber' => 2, 'positionInCycle' => 3, 'completedCyclesAfter' => 2], '5 eligible -> Cycle 2 Pos 3 + completes cycle 2');

// 3. Tier extraction per position
$cfg = ['enabled' => 1, 'reward_1_paise' => 5000, 'reward_2_paise' => 7500, 'reward_3_paise' => 10000];
check(plan_referral_tier_paise($cfg, 1) === 5000, 'Position 1 maps to reward_1_paise');
check(plan_referral_tier_paise($cfg, 2) === 7500, 'Position 2 maps to reward_2_paise');
check(plan_referral_tier_paise($cfg, 3) === 10000, 'Position 3 maps to reward_3_paise');
check(plan_referral_tier_paise($cfg, 4) === 0, 'Out-of-range position returns 0');

// 4. Eligibility conditions (all 8 backend constraints)
check(plan_referral_eligible_for_purchase(10, 20, 1, 'active', 10000, false, true, 5000), 'First active positive investment qualifies');
check(!plan_referral_eligible_for_purchase(0, 20, 1, 'active', 10000, false, true, 5000), 'Missing referrer never qualifies');
check(!plan_referral_eligible_for_purchase(20, 20, 1, 'active', 10000, false, true, 5000), 'Self-referral never qualifies');
check(!plan_referral_eligible_for_purchase(10, 20, 2, 'active', 10000, false, true, 5000), 'Second investment never qualifies');
check(!plan_referral_eligible_for_purchase(10, 20, 1, 'pending', 10000, false, true, 5000), 'Pending investment never qualifies');
check(!plan_referral_eligible_for_purchase(10, 20, 1, 'failed', 10000, false, true, 5000), 'Failed investment never qualifies');
check(!plan_referral_eligible_for_purchase(10, 20, 1, 'cancelled', 10000, false, true, 5000), 'Cancelled investment never qualifies');
check(!plan_referral_eligible_for_purchase(10, 20, 1, 'active', 0, false, true, 5000), 'Zero-amount investment never qualifies');
check(!plan_referral_eligible_for_purchase(10, 20, 1, 'active', 10000, true, true, 5000), 'Already awarded invited user never qualifies');
check(!plan_referral_eligible_for_purchase(10, 20, 1, 'active', 10000, false, false, 5000), 'Disabled plan never qualifies');
check(!plan_referral_eligible_for_purchase(10, 20, 1, 'active', 10000, false, true, 0), 'Zero-paise tier never qualifies');

// 5. Validation rules
$validEnabled = plan_referral_validate_input(['enabled' => true, 'reward1' => 50, 'reward2' => 75, 'reward3' => 100]);
check($validEnabled['errors'] === [] && $validEnabled['reward1Paise'] === 5000, 'Enabled plan with positive rewards passes validation');
$invalidZeroTier = plan_referral_validate_input(['enabled' => true, 'reward1' => 50, 'reward2' => 0, 'reward3' => 100]);
check(isset($invalidZeroTier['errors']['reward2']), 'Enabled plan with 0 reward fails field reward2');
$validDisabled = plan_referral_validate_input(['enabled' => false, 'reward1' => 0, 'reward2' => 75, 'reward3' => 0]);
check($validDisabled['errors'] === [] && $validDisabled['enabled'] === false, 'Disabled plan allows 0 rewards');

echo "ALL $passed PLAN REFERRAL REWARDS ASSERTIONS PASSED\n";
```

- [ ] **Step 2: Run test to verify it fails before implementation**

Run: `php backend/tests/plan_referral_rewards_test.php`  
Expected: FAIL (`Call to undefined function plan_referral_ist_date()`).

- [ ] **Step 3: Create migration `015_plan_referral_rewards.sql`**

Write `backend/database/migrations/015_plan_referral_rewards.sql`:

```sql
-- 015_plan_referral_rewards.sql: Plan-wise 1st/2nd/3rd daily IST referral reward config, cycle progress, and audit awards.

CREATE TABLE IF NOT EXISTS plan_referral_rewards (
  plan_id INT UNSIGNED NOT NULL,
  enabled TINYINT(1) NOT NULL DEFAULT 0,
  reward_1_paise BIGINT UNSIGNED NOT NULL DEFAULT 0,
  reward_2_paise BIGINT UNSIGNED NOT NULL DEFAULT 0,
  reward_3_paise BIGINT UNSIGNED NOT NULL DEFAULT 0,
  updated_by_admin_id INT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (plan_id),
  CONSTRAINT fk_plan_ref_rewards_plan FOREIGN KEY (plan_id) REFERENCES plans(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS plan_referral_progress (
  referrer_user_id INT UNSIGNED NOT NULL,
  plan_id INT UNSIGNED NOT NULL,
  reward_date DATE NOT NULL,
  eligible_count INT UNSIGNED NOT NULL DEFAULT 0,
  completed_cycles INT UNSIGNED NOT NULL DEFAULT 0,
  total_reward_paise BIGINT UNSIGNED NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (referrer_user_id, plan_id, reward_date),
  KEY idx_plan_ref_progress_plan_date (plan_id, reward_date),
  CONSTRAINT fk_plan_ref_progress_user FOREIGN KEY (referrer_user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_plan_ref_progress_plan FOREIGN KEY (plan_id) REFERENCES plans(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS plan_referral_awards (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  referrer_user_id INT UNSIGNED NOT NULL,
  referred_user_id INT UNSIGNED NOT NULL,
  plan_id INT UNSIGNED NOT NULL,
  investment_public_id VARCHAR(32) NOT NULL,
  reward_date DATE NOT NULL,
  cycle_number INT UNSIGNED NOT NULL,
  position_in_cycle TINYINT UNSIGNED NOT NULL,
  reward_paise BIGINT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_plan_ref_award_referred (referred_user_id),
  UNIQUE KEY uq_plan_ref_award_inv (investment_public_id),
  UNIQUE KEY uq_plan_ref_award_slot (referrer_user_id, plan_id, reward_date, cycle_number, position_in_cycle),
  KEY idx_plan_ref_award_referrer_date (referrer_user_id, reward_date, plan_id),
  KEY idx_plan_ref_award_plan_date (plan_id, reward_date, id),
  CONSTRAINT fk_plan_ref_awards_referrer FOREIGN KEY (referrer_user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_plan_ref_awards_referred FOREIGN KEY (referred_user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_plan_ref_awards_plan FOREIGN KEY (plan_id) REFERENCES plans(id) ON DELETE RESTRICT,
  CONSTRAINT ck_plan_ref_award_pos CHECK (position_in_cycle IN (1, 2, 3))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Seed existing non-deleted plans disabled with 0/0/0 rewards until configured by Admin.
INSERT IGNORE INTO plan_referral_rewards (plan_id, enabled, reward_1_paise, reward_2_paise, reward_3_paise)
SELECT id, 0, 0, 0, 0 FROM plans WHERE deleted_at IS NULL;
```

- [ ] **Step 4: Create `backend/api/v1/services/plan-referral-rewards.php` with pure domain helpers & wire into `ledger.php`**

Write `backend/api/v1/services/plan-referral-rewards.php`:

```php
<?php
declare(strict_types=1);
/** Plan-wise 1st/2nd/3rd daily IST referral reward helpers, transactional awarder, and dashboard aggregators. */

const PLAN_REFERRAL_MAX_INR = 1000000;

/** Returns current calendar date (YYYY-MM-DD) in Asia/Kolkata for daily cycle partitioning. */
function plan_referral_ist_date(?DateTimeImmutable $now = null): string {
  $tz = new DateTimeZone('Asia/Kolkata');
  $dt = $now ?? new DateTimeImmutable('now', $tz);
  return $dt->setTimezone($tz)->format('Y-m-d');
}

/** Computes next cycle number, 1..3 position, and post-award completed cycles count from prior eligible count. */
function plan_referral_next_slot(int $eligibleCount): array {
  $safeCount = max(0, $eligibleCount);
  return [
    'cycleNumber' => intdiv($safeCount, 3) + 1,
    'positionInCycle' => ($safeCount % 3) + 1,
    'completedCyclesAfter' => intdiv($safeCount + 1, 3),
  ];
}

/** Returns tier reward amount in paise for cycle position 1, 2, or 3. */
function plan_referral_tier_paise(array $configRow, int $positionInCycle): int {
  return match ($positionInCycle) {
    1 => max(0, (int)($configRow['reward_1_paise'] ?? 0)),
    2 => max(0, (int)($configRow['reward_2_paise'] ?? 0)),
    3 => max(0, (int)($configRow['reward_3_paise'] ?? 0)),
    default => 0,
  };
}

/** Pure rule check enforcing all 8 eligibility invariants before crediting any reward. */
function plan_referral_eligible_for_purchase(
  int $referrerId,
  int $buyerId,
  int $successfulInvCount,
  string $investmentStatus,
  int $amountPaise,
  bool $alreadyAwarded,
  bool $planEnabled,
  int $tierPaise
): bool {
  return $referrerId > 0
    && $referrerId !== $buyerId
    && $successfulInvCount === 1
    && $investmentStatus === 'active'
    && $amountPaise > 0
    && !$alreadyAwarded
    && $planEnabled
    && $tierPaise > 0;
}

/** Validates admin referral reward config payload; requires >= 1 INR per tier when enabled. */
function plan_referral_validate_input(array $in): array {
  $errors = [];
  $enabledRaw = $in['enabled'] ?? false;
  if (!is_bool($enabledRaw)) {
    $errors['enabled'] = 'Must be true or false';
  }
  $enabled = $enabledRaw === true;
  $min = $enabled ? 1 : 0;

  $parsed = [];
  foreach (['reward1', 'reward2', 'reward3'] as $key) {
    $val = $in[$key] ?? null;
    if (!is_int($val) || $val < $min || $val > PLAN_REFERRAL_MAX_INR) {
      $errors[$key] = $enabled
        ? 'Must be an integer between ₹1 and ₹' . number_format(PLAN_REFERRAL_MAX_INR)
        : 'Must be an integer between ₹0 and ₹' . number_format(PLAN_REFERRAL_MAX_INR);
      $parsed[$key] = 0;
    } else {
      $parsed[$key] = $val;
    }
  }

  return [
    'enabled' => $enabled,
    'reward1Paise' => $parsed['reward1'] * 100,
    'reward2Paise' => $parsed['reward2'] * 100,
    'reward3Paise' => $parsed['reward3'] * 100,
    'errors' => $errors,
  ];
}
```

Edit `backend/api/v1/services/ledger.php` lines 5–7 to require `plan-referral-rewards.php`:

```php
require_once __DIR__ . '/gift-codes.php';
require_once __DIR__ . '/joining-bonus.php';
require_once __DIR__ . '/plan-referral-rewards.php';
```

- [ ] **Step 5: Run test + syntax lint to verify Task 1 passes**

Run:
`php -l backend/api/v1/services/plan-referral-rewards.php; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; php -l backend/api/v1/services/ledger.php; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; php backend/tests/plan_referral_rewards_test.php`

Expected: `No syntax errors detected` and `ALL 20 PLAN REFERRAL REWARDS ASSERTIONS PASSED`.

- [ ] **Step 6: Commit Task 1**

```powershell
git add backend/database/migrations/015_plan_referral_rewards.sql backend/api/v1/services/plan-referral-rewards.php backend/api/v1/services/ledger.php backend/tests/plan_referral_rewards_test.php
git commit -m "feat: add plan-wise referral reward schema and domain helpers"
```

---

### Task 2: Transactional Purchase Reward Engine & Deadlock-Safe `MoneyController` Integration

**Files:**
- Modify: `backend/api/v1/services/plan-referral-rewards.php`
- Modify: `backend/api/v1/controllers/MoneyController.php:282-329`
- Modify: `backend/tests/plan_referral_rewards_test.php`

**Interfaces:**
- Consumes: `lock_wallet()`, `record_wallet_tx()`, `plan_referral_*` pure helpers, `tx()` in `MoneyController.php`
- Produces in `plan-referral-rewards.php`:
  - `plan_referral_referrer_for_buyer(PDO $p, int $buyerId): ?int` (reads `referrals` + verifies active non-deleted referrer `!= $buyerId`, called BEFORE locking any wallets)
  - `award_plan_referral_reward(PDO $p, int $buyerId, array $plan, string $invPublicId, int $amountPaise, ?int $referrerId, ?DateTimeImmutable $now = null): array`

- [ ] **Step 1: Add failing `--with-db` integration tests in `backend/tests/plan_referral_rewards_test.php`**

Append DB test harness imports and `--with-db` assertions to `backend/tests/plan_referral_rewards_test.php` (matching `joining_bonus_test.php` DB setup pattern, importing `001`, `005`, `011`, `012`, `015`):

```php
// Stub API controller globals only when running DB integration checks
if (in_array('--with-db', $argv, true)) {
  $name = getenv('PB_TEST_DB_NAME') ?: 'powerbank_plan_ref_test';
  if (!preg_match('/^[a-zA-Z0-9_]+_test$/', $name)) {
    throw new RuntimeException('Use an isolated _test database');
  }
  function app_config(): array {
    global $name;
    return ['db' => ['host' => '127.0.0.1', 'port' => (int)(getenv('PB_TEST_DB_PORT') ?: 33307), 'name' => $name, 'user' => 'root', 'pass' => '']];
  }
  require dirname(__DIR__) . '/api/v1/config/database.php';
  require dirname(__DIR__) . '/api/v1/helpers/validator.php';
  require dirname(__DIR__) . '/api/v1/controllers/MoneyController.php';

  final class PlanRefTestResult extends RuntimeException {
    public function __construct(public array $data) { parent::__construct('response'); }
  }
  function ok(array $data, int $status = 200): never { throw new PlanRefTestResult($data); }
  function fail(int $status, string $code, string $message, array $fields = []): never { throw new RuntimeException($code); }
  function require_user(): array { return ['id' => $GLOBALS['test_buyer']]; }
  function body(): array { return ['planId' => $GLOBALS['test_plan_id']]; }
  function iso_utc(?string $value): ?string { return $value === null ? null : $value . 'Z'; }
  function buy_plan(int $uid, int $planId): array {
    $GLOBALS['test_buyer'] = $uid;
    $GLOBALS['test_plan_id'] = $planId;
    try { money_investment_create(); } catch (PlanRefTestResult $r) { return $r->data; }
  }

  $p = db();
  if ($p->query('SHOW TABLES')->fetchColumn()) throw new RuntimeException('Test database must be empty');
  foreach (['001_schema.sql', '005_money_mxpay.sql', '011_joining_bonus.sql', '012_gift_codes.sql', '015_plan_referral_rewards.sql'] as $file) {
    $p->exec((string)file_get_contents(dirname(__DIR__) . '/database/migrations/' . $file));
  }

  $p->exec("INSERT INTO plans (id, name, display_price, display_daily, duration_days, status, sort_order) VALUES
    (1, 'Basic Plan', 100, 10, 5, 'active', 1),
    (2, 'Silver Plan', 500, 60, 5, 'active', 2),
    (3, 'Paused Plan', 200, 20, 5, 'active', 3)");
  $p->exec("INSERT INTO plan_referral_rewards (plan_id, enabled, reward_1_paise, reward_2_paise, reward_3_paise) VALUES
    (1, 1, 5000, 7500, 10000),
    (2, 1, 10000, 15000, 20000),
    (3, 0, 5000, 7500, 10000)
    ON DUPLICATE KEY UPDATE enabled = VALUES(enabled), reward_1_paise = VALUES(reward_1_paise), reward_2_paise = VALUES(reward_2_paise), reward_3_paise = VALUES(reward_3_paise)");

  $hash = password_hash('local-test-only', PASSWORD_DEFAULT);
  $us = $p->prepare('INSERT INTO users (id, public_id, full_name, mobile, password_hash) VALUES (?, ?, ?, ?, ?)');
  $us->execute([1, 'REF0001', 'Referrer One', '9000000001', $hash]);
  $p->exec("INSERT INTO invitation_codes (id, code, owner_user_id) VALUES (1, 'REF1CODE', 1)");
  $rs = $p->prepare('INSERT INTO referrals (referrer_user_id, referred_user_id, invitation_code_id) VALUES (1, ?, 1)');

  for ($id = 2; $id <= 8; $id++) {
    $us->execute([$id, "BUY000$id", "Buyer $id", '900000000' . $id, $hash]);
    $rs->execute([$id]);
    ensure_wallet($p, $id);
    $p->prepare('UPDATE wallets SET deposit_paise = 200000 WHERE user_id = ?')->execute([$id]);
  }
  // Buyer 9 has 0 balance (failed purchase test)
  $us->execute([9, 'BUY0009', 'Broke Buyer', '9000000009', $hash]);
  $rs->execute([9]);
  ensure_wallet($p, 9);

  // Buyers 2,3,4,5 buy Basic Plan (1): 50 + 75 + 100 + 50 (cycle reset!) = ₹275
  buy_plan(2, 1);
  buy_plan(3, 1);
  buy_plan(4, 1);
  buy_plan(5, 1);

  // Buyer 2 buys Basic Plan a SECOND time -> must NOT award duplicate reward
  buy_plan(2, 1);

  // Buyer 6 buys Silver Plan (2) same day -> independent cycle starts at 1st = ₹100
  buy_plan(6, 2);

  // Buyer 7 buys Paused Plan (3, enabled = 0) -> zero reward, then buys Basic Plan (no longer 1st investment!) -> zero reward
  buy_plan(7, 3);
  buy_plan(7, 1);

  // Buyer 9 fails insufficient balance -> zero reward
  try { buy_plan(9, 1); throw new LogicException('Expected insufficient_balance'); } catch (RuntimeException $e) {
    check($e->getMessage() === 'insufficient_balance', 'Insufficient balance purchase rejects cleanly');
  }

  // Referrer wallet must have ₹275 + ₹100 = ₹375 (37500 paise) withdrawable + earned
  $rw = $p->query('SELECT withdrawable_paise, total_earned_paise FROM wallets WHERE user_id = 1')->fetch();
  check((int)$rw['withdrawable_paise'] === 37500 && (int)$rw['total_earned_paise'] === 37500, 'Referrer wallet receives exact ₹375 across Basic cycle + Silver 1st');
  check((int)$p->query("SELECT COUNT(*) FROM wallet_transactions WHERE user_id = 1 AND type = 'referral' AND status = 'success'")->fetchColumn() === 5, 'Exactly 5 referral transactions recorded');
  check((int)$p->query('SELECT eligible_count FROM plan_referral_progress WHERE referrer_user_id = 1 AND plan_id = 1')->fetchColumn() === 4, 'Basic plan has 4 eligible referrals');
  check((int)$p->query('SELECT completed_cycles FROM plan_referral_progress WHERE referrer_user_id = 1 AND plan_id = 1')->fetchColumn() === 1, 'Basic plan has 1 completed cycle');
  check((int)$p->query('SELECT eligible_count FROM plan_referral_progress WHERE referrer_user_id = 1 AND plan_id = 2')->fetchColumn() === 1, 'Silver plan has independent 1 eligible referral');
  check((int)$p->query('SELECT COUNT(*) FROM plan_referral_progress WHERE referrer_user_id = 1 AND plan_id = 3')->fetchColumn() === 0, 'Disabled plan never creates cycle progress');
  check((int)$p->query('SELECT reward_paise FROM referrals WHERE referred_user_id = 2')->fetchColumn() === 5000, 'Buyer 2 synced reward_paise = 5000');
  check((int)$p->query('SELECT reward_paise FROM referrals WHERE referred_user_id = 7')->fetchColumn() === 0, 'Buyer 7 disabled-then-second purchase synced reward_paise = 0');

  // Verify duplicate protection via direct second call on already-awarded investment ID
  $samePlan = $p->query('SELECT * FROM plans WHERE id = 1')->fetch();
  $dup = tx(fn(PDO $pdo) => award_plan_referral_reward($pdo, 6, $samePlan, 'DUP_INV_1', 50000, 1));
  check($dup['credited'] === false, 'Duplicate award attempt on already-awarded buyer is ignored');
}
```

- [ ] **Step 2: Run pure test right now and check syntax cleanly**

Run: `php -l backend/tests/plan_referral_rewards_test.php`  
Expected: `No syntax errors detected`. (Pure run will pass earlier unit tests; `--with-db` requires `award_plan_referral_reward` which isn't implemented yet.)

- [ ] **Step 3: Implement `plan_referral_referrer_for_buyer()` and `award_plan_referral_reward()` in `backend/api/v1/services/plan-referral-rewards.php`**

Append to `backend/api/v1/services/plan-referral-rewards.php`:

```php
/** Resolves active non-deleted inviter user ID BEFORE locking wallets so lock acquisition order stays ascending. */
function plan_referral_referrer_for_buyer(PDO $p, int $buyerId): ?int {
  $s = $p->prepare(
    'SELECT r.referrer_user_id
     FROM referrals r
     JOIN users u ON u.id = r.referrer_user_id
     WHERE r.referred_user_id = ? AND r.referrer_user_id <> ? AND u.deleted_at IS NULL
     LIMIT 1'
  );
  $s->execute([$buyerId, $buyerId]);
  $refId = $s->fetchColumn();
  if ($refId === false) return null;
  $rid = (int)$refId;
  return $rid > 0 ? $rid : null;
}

/**
 * Credits a plan-wise referral reward inside an active purchase transaction.
 * Precondition: caller already acquired ascending lock_wallet() locks for $buyerId (and $referrerId if present).
 */
function award_plan_referral_reward(
  PDO $p,
  int $buyerId,
  array $plan,
  string $invPublicId,
  int $amountPaise,
  ?int $referrerId,
  ?DateTimeImmutable $now = null
): array {
  $none = ['credited' => false, 'amount' => 0];
  if ($referrerId === null || $referrerId <= 0 || $referrerId === $buyerId || $amountPaise <= 0) {
    return $none;
  }

  $planId = (int)($plan['id'] ?? 0);
  if ($planId <= 0) return $none;

  // Verify this just-inserted investment is active and buyer's first successful investment.
  $curSt = $p->prepare('SELECT status FROM investments WHERE public_id = ? LIMIT 1');
  $curSt->execute([$invPublicId]);
  $invStatus = (string)($curSt->fetchColumn() ?: '');

  $cntSt = $p->prepare("SELECT COUNT(*) FROM investments WHERE user_id = ? AND status IN ('active', 'completed') AND amount_paise > 0");
  $cntSt->execute([$buyerId]);
  $successfulCount = (int)$cntSt->fetchColumn();
  if ($successfulCount !== 1 || $invStatus !== 'active') {
    return $none;
  }

  // Load plan reward config with lock to keep tier read & award atomic with concurrent admin edits.
  $cfgSt = $p->prepare('SELECT enabled, reward_1_paise, reward_2_paise, reward_3_paise FROM plan_referral_rewards WHERE plan_id = ? LIMIT 1 FOR UPDATE');
  $cfgSt->execute([$planId]);
  $cfg = $cfgSt->fetch();
  if (!$cfg || (int)$cfg['enabled'] !== 1) {
    return $none;
  }

  // Guard 1: invited user can only earn one referral reward ever across all plans/days.
  $priorSt = $p->prepare('SELECT 1 FROM plan_referral_awards WHERE referred_user_id = ? LIMIT 1');
  $priorSt->execute([$buyerId]);
  if ($priorSt->fetchColumn() !== false) {
    return $none;
  }

  $rewardDate = plan_referral_ist_date($now);

  // Guard 2: serialize (referrer, plan, istDate) cycle position assignment under row lock.
  $p->prepare(
    'INSERT IGNORE INTO plan_referral_progress (referrer_user_id, plan_id, reward_date, eligible_count, completed_cycles, total_reward_paise)
     VALUES (?, ?, ?, 0, 0, 0)'
  )->execute([$referrerId, $planId, $rewardDate]);

  $progSt = $p->prepare(
    'SELECT eligible_count FROM plan_referral_progress WHERE referrer_user_id = ? AND plan_id = ? AND reward_date = ? LIMIT 1 FOR UPDATE'
  );
  $progSt->execute([$referrerId, $planId, $rewardDate]);
  $eligibleCount = (int)$progSt->fetchColumn();

  $slot = plan_referral_next_slot($eligibleCount);
  $cycleNumber = $slot['cycleNumber'];
  $position = $slot['positionInCycle'];
  $rewardPaise = plan_referral_tier_paise($cfg, $position);

  if (!plan_referral_eligible_for_purchase($referrerId, $buyerId, $successfulCount, $invStatus, $amountPaise, false, true, $rewardPaise)) {
    return $none;
  }

  // Guard 3: immutable audit row enforces uniqueness before touching progress or wallet.
  $ins = $p->prepare(
    'INSERT IGNORE INTO plan_referral_awards
       (referrer_user_id, referred_user_id, plan_id, investment_public_id, reward_date, cycle_number, position_in_cycle, reward_paise)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  );
  $ins->execute([$referrerId, $buyerId, $planId, $invPublicId, $rewardDate, $cycleNumber, $position, $rewardPaise]);
  if ($ins->rowCount() !== 1) {
    return $none;
  }

  $nextEligible = $eligibleCount + 1;
  $p->prepare(
    'UPDATE plan_referral_progress
     SET eligible_count = ?, completed_cycles = ?, total_reward_paise = total_reward_paise + ?
     WHERE referrer_user_id = ? AND plan_id = ? AND reward_date = ?'
  )->execute([$nextEligible, $slot['completedCyclesAfter'], $rewardPaise, $referrerId, $planId, $rewardDate]);

  $p->prepare(
    'UPDATE referrals
     SET reward_paise = ?, reward_credited_at = COALESCE(reward_credited_at, UTC_TIMESTAMP())
     WHERE referred_user_id = ? AND reward_paise = 0'
  )->execute([$rewardPaise, $buyerId]);

  $buyerPubSt = $p->prepare('SELECT public_id FROM users WHERE id = ? LIMIT 1');
  $buyerPubSt->execute([$buyerId]);
  $buyerPubId = (string)($buyerPubSt->fetchColumn() ?: ('U' . $buyerId));

  $rw = lock_wallet($p, $referrerId);
  $newDep = (int)$rw['deposit_paise'];
  $newWdr = (int)$rw['withdrawable_paise'] + $rewardPaise;
  $p->prepare('UPDATE wallets SET withdrawable_paise = ?, total_earned_paise = total_earned_paise + ? WHERE user_id = ?')
    ->execute([$newWdr, $rewardPaise, $referrerId]);

  $planName = trim((string)($plan['name'] ?? 'Plan'));
  $note = sprintf('Plan referral reward (%s • %d/3) from %s', $planName, $position, $buyerPubId);
  $txRef = record_wallet_tx($p, $referrerId, 'referral', 'withdrawable', 'credit', $rewardPaise, $newDep + $newWdr, $invPublicId, 'success', $note);

  return [
    'credited' => true,
    'amount' => paise_to_inr($rewardPaise),
    'position' => $position,
    'cycle' => $cycleNumber,
    'txRef' => $txRef,
  ];
}
```

- [ ] **Step 4: Wire deadlock-safe wallet lock order & `award_plan_referral_reward()` into `MoneyController::money_investment_create()`**

Modify `backend/api/v1/controllers/MoneyController.php` lines 298–326:

```php
    $pricePaise = (int)$plan['display_price'] * 100;
    $dailyPaise = (int)$plan['display_daily'] * 100;
    $days = (int)$plan['duration_days'];

    // Resolve inviter before acquiring wallet locks so buyer & referrer locks are always taken in ascending user_id order.
    $referrerId = plan_referral_referrer_for_buyer($p, $uid);
    $walletUserIds = $referrerId !== null ? [$uid, $referrerId] : [$uid];
    sort($walletUserIds, SORT_NUMERIC);
    $lockedWallets = [];
    foreach (array_values(array_unique($walletUserIds)) as $wid) {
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
```

- [ ] **Step 5: Run tests (`plan_referral_rewards_test.php`, `joining_bonus_test.php`, `php -l`)**

Run:
`php -l backend/api/v1/services/plan-referral-rewards.php; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; php -l backend/api/v1/controllers/MoneyController.php; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; php backend/tests/plan_referral_rewards_test.php; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; php backend/tests/joining_bonus_test.php`

And if local MySQL test port (`33307`) is running, recreate `powerbank_plan_ref_test` cleanly and run `php backend/tests/plan_referral_rewards_test.php --with-db`.
Expected: All syntax checks and PHP assertions pass (`joining_bonus_test.php` also stays 100% green).

- [ ] **Step 6: Commit Task 2**

```powershell
git add backend/api/v1/services/plan-referral-rewards.php backend/api/v1/controllers/MoneyController.php backend/tests/plan_referral_rewards_test.php
git commit -m "feat: credit plan-wise referral rewards atomically on first investment"
```

---

### Task 3: Backend Admin & User Referral Endpoints

**Files:**
- Modify: `backend/api/v1/services/plan-referral-rewards.php`
- Modify: `backend/api/v1/controllers/UserController.php:5-65,105-110,215-241`
- Modify: `backend/api/v1/controllers/AdminContentController.php:41-92,104-155`
- Modify: `backend/api/v1/controllers/admin.routes.php:21-35`
- Modify: `backend/tests/plan_referral_rewards_test.php`

**Interfaces:**
- Produces in `plan-referral-rewards.php`:
  - `plan_referral_out_from_row(array $row): array` returning `['enabled' => bool, 'reward1' => int, 'reward2' => int, 'reward3' => int]`
  - `plan_referral_upsert_config(PDO $p, int $planId, array $input, ?int $adminId = null): array`
  - `plan_referral_admin_dashboard(PDO $p, ?DateTimeImmutable $now = null): array`
  - `plan_referral_user_dashboard(PDO $p, int $userId, ?DateTimeImmutable $now = null): array`
- Produces HTTP route in `admin.routes.php`:
  - `PUT /admin/plan-referrals/{id}` → `admin_plan_referral_update($p['id'] ?? '')`

- [ ] **Step 1: Add `--with-db` dashboard & admin upsert tests to `backend/tests/plan_referral_rewards_test.php`**

Append inside the `if (in_array('--with-db', $argv, true))` block of `backend/tests/plan_referral_rewards_test.php`:

```php
  // Verify read-only admin & user dashboard aggregations match DB ledger
  $adminDash = plan_referral_admin_dashboard($p);
  check((int)$adminDash['summary']['enabledPlansCount'] === 2, 'Admin dashboard shows 2 enabled plans');
  check((int)$adminDash['summary']['todayEligibleReferrals'] === 5, 'Admin dashboard shows 5 today eligible referrals');
  check((int)$adminDash['summary']['todayCompletedCycles'] === 1, 'Admin dashboard shows 1 today completed cycle');
  check((float)$adminDash['summary']['todayRewardEarnings'] === 375.0, 'Admin dashboard shows ₹375 today reward payouts');
  check(count($adminDash['recentAwards']) === 5, 'Admin dashboard returns 5 recent awards');

  $userDash = plan_referral_user_dashboard($p, 1);
  check((int)$userDash['summary']['todayEligibleReferrals'] === 5, 'User dashboard shows 5 today eligible referrals');
  check((int)$userDash['summary']['todayCompletedCycles'] === 1, 'User dashboard shows 1 completed cycle');
  check((float)$userDash['summary']['totalEarnings'] === 375.0, 'User dashboard shows ₹375 total earnings');
  $basicUserRow = array_values(array_filter($userDash['planReferrals'], fn($x) => $x['planId'] === '1'))[0] ?? null;
  check($basicUserRow !== null && $basicUserRow['currentCycleCount'] === 1 && $basicUserRow['nextPosition'] === 2 && $basicUserRow['nextReward'] === 75, 'User Basic Plan shows 1/3 progress and next 2nd = ₹75');
```

- [ ] **Step 2: Implement `plan_referral_out_from_row`, `plan_referral_upsert_config`, `plan_referral_admin_dashboard`, and `plan_referral_user_dashboard` in `plan-referral-rewards.php`**

Append to `backend/api/v1/services/plan-referral-rewards.php`:

```php
/** Extracts API shape for plan.referralRewards from joined plan_referral_rewards columns (defaults disabled 0/0/0). */
function plan_referral_out_from_row(array $row): array {
  return [
    'enabled' => (bool)($row['prr_enabled'] ?? 0),
    'reward1' => (int)floor(((int)($row['prr_reward_1_paise'] ?? 0)) / 100),
    'reward2' => (int)floor(((int)($row['prr_reward_2_paise'] ?? 0)) / 100),
    'reward3' => (int)floor(((int)($row['prr_reward_3_paise'] ?? 0)) / 100),
  ];
}

/** Validates and upserts per-plan referral configuration inside current DB connection/transaction. */
function plan_referral_upsert_config(PDO $p, int $planId, array $input, ?int $adminId = null): array {
  $val = plan_referral_validate_input($input);
  if ($val['errors'] !== []) {
    fail(422, 'validation', 'Please fix the highlighted fields', $val['errors']);
  }
  $p->prepare(
    'INSERT INTO plan_referral_rewards (plan_id, enabled, reward_1_paise, reward_2_paise, reward_3_paise, updated_by_admin_id)
     VALUES (?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       enabled = VALUES(enabled),
       reward_1_paise = VALUES(reward_1_paise),
       reward_2_paise = VALUES(reward_2_paise),
       reward_3_paise = VALUES(reward_3_paise),
       updated_by_admin_id = VALUES(updated_by_admin_id)'
  )->execute([$planId, $val['enabled'] ? 1 : 0, $val['reward1Paise'], $val['reward2Paise'], $val['reward3Paise'], $adminId]);

  $s = $p->prepare(
    'SELECT enabled AS prr_enabled, reward_1_paise AS prr_reward_1_paise, reward_2_paise AS prr_reward_2_paise, reward_3_paise AS prr_reward_3_paise
     FROM plan_referral_rewards WHERE plan_id = ? LIMIT 1'
  );
  $s->execute([$planId]);
  return plan_referral_out_from_row($s->fetch() ?: []);
}

/** Read-only platform-wide grouped plan referral dashboard for /admin/referrals. */
function plan_referral_admin_dashboard(PDO $p, ?DateTimeImmutable $now = null): array {
  $today = plan_referral_ist_date($now);
  $planRows = $p->query(
    'SELECT pl.id, pl.name, pl.status, pl.display_price,
            COALESCE(prr.enabled, 0) AS prr_enabled,
            COALESCE(prr.reward_1_paise, 0) AS prr_reward_1_paise,
            COALESCE(prr.reward_2_paise, 0) AS prr_reward_2_paise,
            COALESCE(prr.reward_3_paise, 0) AS prr_reward_3_paise
     FROM plans pl
     LEFT JOIN plan_referral_rewards prr ON prr.plan_id = pl.id
     WHERE pl.deleted_at IS NULL
     ORDER BY pl.sort_order ASC, pl.id ASC'
  )->fetchAll();

  $todayProg = [];
  $ts = $p->prepare(
    'SELECT plan_id,
            COALESCE(SUM(eligible_count), 0) AS eligible,
            COALESCE(SUM(completed_cycles), 0) AS cycles,
            COALESCE(SUM(total_reward_paise), 0) AS reward_paise
     FROM plan_referral_progress WHERE reward_date = ? GROUP BY plan_id'
  );
  $ts->execute([$today]);
  foreach ($ts->fetchAll() as $r) $todayProg[(int)$r['plan_id']] = $r;

  $allProg = [];
  foreach ($p->query(
    'SELECT plan_id,
            COALESCE(SUM(eligible_count), 0) AS eligible,
            COALESCE(SUM(completed_cycles), 0) AS cycles,
            COALESCE(SUM(total_reward_paise), 0) AS reward_paise
     FROM plan_referral_progress GROUP BY plan_id'
  )->fetchAll() as $r) {
    $allProg[(int)$r['plan_id']] = $r;
  }

  $summary = [
    'todayEligibleReferrals' => 0,
    'todayCompletedCycles' => 0,
    'todayRewardEarnings' => 0.0,
    'totalEligibleReferrals' => 0,
    'totalCompletedCycles' => 0,
    'totalRewardEarnings' => 0.0,
    'enabledPlansCount' => 0,
  ];
  $plansOut = [];
  foreach ($planRows as $row) {
    $pid = (int)$row['id'];
    $cfg = plan_referral_out_from_row($row);
    $tp = $todayProg[$pid] ?? ['eligible' => 0, 'cycles' => 0, 'reward_paise' => 0];
    $ap = $allProg[$pid] ?? ['eligible' => 0, 'cycles' => 0, 'reward_paise' => 0];
    $todayEarned = paise_to_inr((int)$tp['reward_paise']);
    $totalEarned = paise_to_inr((int)$ap['reward_paise']);

    if ($cfg['enabled']) $summary['enabledPlansCount']++;
    $summary['todayEligibleReferrals'] += (int)$tp['eligible'];
    $summary['todayCompletedCycles'] += (int)$tp['cycles'];
    $summary['todayRewardEarnings'] = round($summary['todayRewardEarnings'] + $todayEarned, 2);
    $summary['totalEligibleReferrals'] += (int)$ap['eligible'];
    $summary['totalCompletedCycles'] += (int)$ap['cycles'];
    $summary['totalRewardEarnings'] = round($summary['totalRewardEarnings'] + $totalEarned, 2);

    $plansOut[] = [
      'planId' => (string)$pid,
      'planName' => (string)$row['name'],
      'planStatus' => (string)$row['status'],
      'planPrice' => (int)$row['display_price'],
      'enabled' => $cfg['enabled'],
      'reward1' => $cfg['reward1'],
      'reward2' => $cfg['reward2'],
      'reward3' => $cfg['reward3'],
      'todayEligibleReferrals' => (int)$tp['eligible'],
      'todayCompletedCycles' => (int)$tp['cycles'],
      'todayEarnings' => $todayEarned,
      'totalEligibleReferrals' => (int)$ap['eligible'],
      'totalCompletedCycles' => (int)$ap['cycles'],
      'totalEarnings' => $totalEarned,
    ];
  }

  $recent = array_map(fn($r) => [
    'id' => (string)$r['id'],
    'planId' => (string)$r['plan_id'],
    'planName' => (string)$r['plan_name'],
    'referrerId' => (string)$r['referrer_public_id'],
    'referrerName' => (string)$r['referrer_name'],
    'referredId' => (string)$r['referred_public_id'],
    'referredName' => (string)$r['referred_name'],
    'investmentId' => (string)$r['investment_public_id'],
    'rewardDate' => (string)$r['reward_date'],
    'cycleNumber' => (int)$r['cycle_number'],
    'positionInCycle' => (int)$r['position_in_cycle'],
    'rewardAmount' => paise_to_inr((int)$r['reward_paise']),
    'createdAt' => iso_utc($r['created_at']),
  ], $p->query(
    'SELECT a.*, pl.name AS plan_name,
            rr.public_id AS referrer_public_id, rr.full_name AS referrer_name,
            ru.public_id AS referred_public_id, ru.full_name AS referred_name
     FROM plan_referral_awards a
     JOIN plans pl ON pl.id = a.plan_id
     JOIN users rr ON rr.id = a.referrer_user_id
     JOIN users ru ON ru.id = a.referred_user_id
     ORDER BY a.id DESC LIMIT 50'
  )->fetchAll());

  return [
    'todayDate' => $today,
    'summary' => $summary,
    'plans' => $plansOut,
    'recentAwards' => $recent,
  ];
}

/** Read-only user-scoped grouped plan referral dashboard for /me/referrals (/team). */
function plan_referral_user_dashboard(PDO $p, int $userId, ?DateTimeImmutable $now = null): array {
  $today = plan_referral_ist_date($now);
  $planRows = $p->query(
    'SELECT pl.id, pl.name, pl.status, pl.display_price,
            COALESCE(prr.enabled, 0) AS prr_enabled,
            COALESCE(prr.reward_1_paise, 0) AS prr_reward_1_paise,
            COALESCE(prr.reward_2_paise, 0) AS prr_reward_2_paise,
            COALESCE(prr.reward_3_paise, 0) AS prr_reward_3_paise
     FROM plans pl
     LEFT JOIN plan_referral_rewards prr ON prr.plan_id = pl.id
     WHERE pl.deleted_at IS NULL
     ORDER BY pl.sort_order ASC, pl.id ASC'
  )->fetchAll();

  $todayMap = [];
  $ts = $p->prepare(
    'SELECT plan_id, eligible_count, completed_cycles, total_reward_paise
     FROM plan_referral_progress WHERE referrer_user_id = ? AND reward_date = ?'
  );
  $ts->execute([$userId, $today]);
  foreach ($ts->fetchAll() as $r) $todayMap[(int)$r['plan_id']] = $r;

  $allMap = [];
  $as = $p->prepare(
    'SELECT plan_id,
            COALESCE(SUM(eligible_count), 0) AS eligible,
            COALESCE(SUM(completed_cycles), 0) AS cycles,
            COALESCE(SUM(total_reward_paise), 0) AS reward_paise
     FROM plan_referral_progress WHERE referrer_user_id = ? GROUP BY plan_id'
  );
  $as->execute([$userId]);
  foreach ($as->fetchAll() as $r) $allMap[(int)$r['plan_id']] = $r;

  $summary = [
    'todayDate' => $today,
    'todayEligibleReferrals' => 0,
    'todayCompletedCycles' => 0,
    'todayEarnings' => 0.0,
    'totalEligibleReferrals' => 0,
    'totalCompletedCycles' => 0,
    'totalEarnings' => 0.0,
  ];
  $plansOut = [];

  foreach ($planRows as $row) {
    $pid = (int)$row['id'];
    $cfg = plan_referral_out_from_row($row);
    $tp = $todayMap[$pid] ?? ['eligible_count' => 0, 'completed_cycles' => 0, 'total_reward_paise' => 0];
    $ap = $allMap[$pid] ?? ['eligible' => 0, 'cycles' => 0, 'reward_paise' => 0];

    $todayElig = (int)$tp['eligible_count'];
    $todayCycles = (int)$tp['completed_cycles'];
    $todayEarn = paise_to_inr((int)$tp['total_reward_paise']);
    $totalElig = (int)$ap['eligible'];
    $totalCycles = (int)$ap['cycles'];
    $totalEarn = paise_to_inr((int)$ap['reward_paise']);

    $summary['todayEligibleReferrals'] += $todayElig;
    $summary['todayCompletedCycles'] += $todayCycles;
    $summary['todayEarnings'] = round($summary['todayEarnings'] + $todayEarn, 2);
    $summary['totalEligibleReferrals'] += $totalElig;
    $summary['totalCompletedCycles'] += $totalCycles;
    $summary['totalEarnings'] = round($summary['totalEarnings'] + $totalEarn, 2);

    $isVisibleToUser = ($row['status'] === 'active' && $cfg['enabled']) || $totalElig > 0 || $totalEarn > 0;
    if (!$isVisibleToUser) continue;

    $slot = plan_referral_next_slot($todayElig);
    $nextPos = $slot['positionInCycle'];
    $nextReward = match ($nextPos) {
      1 => $cfg['reward1'],
      2 => $cfg['reward2'],
      3 => $cfg['reward3'],
      default => 0,
    };

    $plansOut[] = [
      'planId' => (string)$pid,
      'planName' => (string)$row['name'],
      'planPrice' => (int)$row['display_price'],
      'enabled' => $cfg['enabled'],
      'reward1' => $cfg['reward1'],
      'reward2' => $cfg['reward2'],
      'reward3' => $cfg['reward3'],
      'todayEligibleReferrals' => $todayElig,
      'todayCompletedCycles' => $todayCycles,
      'currentCycleCount' => $todayElig % 3,
      'nextPosition' => $nextPos,
      'nextReward' => $cfg['enabled'] ? $nextReward : 0,
      'todayEarnings' => $todayEarn,
      'totalEligibleReferrals' => $totalElig,
      'totalCompletedCycles' => $totalCycles,
      'totalEarnings' => $totalEarn,
    ];
  }

  return ['summary' => $summary, 'planReferrals' => $plansOut];
}
```

- [ ] **Step 3: Wire into `UserController.php`, `AdminContentController.php`, and `admin.routes.php`**

Update `backend/api/v1/controllers/UserController.php`:

1. Extend `plan_out(array $p)` (`lines 5-20`):
```php
function plan_out(array $p): array {
  $days = (int)$p['duration_days'];
  return [
    'id' => (string)$p['id'],
    'name' => $p['name'],
    'icon' => $p['icon'],
    'imageUrl' => $p['image_url'] ?? null,
    'price' => (int)$p['display_price'],
    'daily' => (int)$p['display_daily'],
    'duration' => $days,
    'validity' => "$days days",
    'description' => $p['description'],
    'status' => $p['status'],
    'sortOrder' => (int)$p['sort_order'],
    'referralRewards' => plan_referral_out_from_row($p),
  ];
}
```
2. Join `plan_referral_rewards` in `user_plans()` (`line 62`) and `user_dashboard()` (`line 106`):
```php
const PLAN_SELECT_JOIN_REF = "SELECT p.*, prr.enabled AS prr_enabled, prr.reward_1_paise AS prr_reward_1_paise, prr.reward_2_paise AS prr_reward_2_paise, prr.reward_3_paise AS prr_reward_3_paise FROM plans p LEFT JOIN plan_referral_rewards prr ON prr.plan_id = p.id";

function user_plans(): never {
  $rows = db()->query(PLAN_SELECT_JOIN_REF . " WHERE p.status = 'active' AND p.deleted_at IS NULL ORDER BY p.sort_order ASC, p.id ASC")->fetchAll();
  ok(['plans' => array_map('plan_out', $rows)]);
}
```
And in `user_dashboard()`:
```php
  $plans = array_map('plan_out', $p->query(PLAN_SELECT_JOIN_REF . " WHERE p.status = 'active' AND p.deleted_at IS NULL ORDER BY p.sort_order ASC, p.id ASC")->fetchAll());
```
3. Extend `user_referrals()` (`lines 222-240`):
```php
  $planRefDash = plan_referral_user_dashboard($p, $uid);

  ok([
    'inviteCode' => $inviteCode,
    'commissionEarned' => paise_to_inr($income['commissionPaise']),
    'commissionByLevel' => array_map('paise_to_inr', $income['levels']),
    'membersByLevel' => $counts,
    'downline' => $downline,
    'teamIncome' => $income['teamIncome'],
    'invitedBy' => $invRow ? ['code' => $invRow['code'], 'name' => $invRow['referrer_name'] ?? 'Fruitgo'] : null,
    'bonusEarned' => paise_to_inr($bonusPaise),
    'referrals' => $list,
    'planReferralSummary' => $planRefDash['summary'],
    'planReferrals' => $planRefDash['planReferrals'],
  ]);
```

Update `backend/api/v1/controllers/AdminContentController.php`:

1. Add `admin_plan_fetch_joined()` helper & update `admin_plans_list()`:
```php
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
```
2. Update `admin_plan_create()` and `admin_plan_update()` to atomically validate & persist `referralRewards`:
```php
function admin_plan_create(): never {
  $a = require_admin('admin');
  $b = body();
  $in = plan_input();
  $refInput = is_array($b['referralRewards'] ?? null) ? $b['referralRewards'] : null;
  if ($refInput !== null) {
    $val = plan_referral_validate_input($refInput);
    if ($val['errors'] !== []) fail(422, 'validation', 'Please fix the highlighted fields', $val['errors']);
  }
  $adminId = (int)$a['id'];
  $out = tx(function (PDO $p) use ($in, $refInput, $adminId) {
    $p->prepare('INSERT INTO plans (name, icon, image_url, display_price, display_daily, duration_days, description, status, sort_order) VALUES (?,?,?,?,?,?,?,?,?)')
      ->execute([$in['name'], $in['icon'], $in['imageUrl'], $in['price'], $in['daily'], $in['duration'], $in['description'], $in['status'], $in['sortOrder']]);
    $id = (int)$p->lastInsertId();
    plan_referral_upsert_config($p, $id, $refInput ?? ['enabled' => false, 'reward1' => 0, 'reward2' => 0, 'reward3' => 0], $adminId);
    return plan_out(admin_plan_fetch_joined($p, $id));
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
  if (array_keys($b) === ['status']) {
    $v = new V($b);
    $st = $v->oneOf('status', ['active', 'inactive']);
    $v->done();
    $p->prepare('UPDATE plans SET status = ? WHERE id = ?')->execute([$st, $pid]);
    $out = plan_out(admin_plan_fetch_joined($p, $pid));
  } else {
    $in = plan_input();
    $refInput = is_array($b['referralRewards'] ?? null) ? $b['referralRewards'] : null;
    if ($refInput !== null) {
      $val = plan_referral_validate_input($refInput);
      if ($val['errors'] !== []) fail(422, 'validation', 'Please fix the highlighted fields', $val['errors']);
    }
    $out = tx(function (PDO $pdo) use ($pid, $in, $refInput, $adminId) {
      $pdo->prepare('UPDATE plans SET name = ?, icon = ?, image_url = ?, display_price = ?, display_daily = ?, duration_days = ?, description = ?, status = ?, sort_order = ? WHERE id = ?')
        ->execute([$in['name'], $in['icon'], $in['imageUrl'], $in['price'], $in['daily'], $in['duration'], $in['description'], $in['status'], $in['sortOrder'], $pid]);
      if ($refInput !== null) {
        plan_referral_upsert_config($pdo, $pid, $refInput, $adminId);
      }
      return plan_out(admin_plan_fetch_joined($pdo, $pid));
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
```
3. Extend `admin_referrals()` to include `r.reward_paise` on `$referrals` and `'planReferralRewards' => plan_referral_admin_dashboard($p)` in `ok([...])`.

Update `backend/api/v1/controllers/admin.routes.php` after line 28:
```php
  'PUT /admin/plan-referrals/{id}' => fn(array $p) => admin_plan_referral_update($p['id'] ?? ''),
```

- [ ] **Step 4: Run PHP lint and unit/integration tests**

Run:
`foreach ($f in @('backend/api/v1/services/plan-referral-rewards.php','backend/api/v1/controllers/UserController.php','backend/api/v1/controllers/AdminContentController.php','backend/api/v1/controllers/admin.routes.php')) { php -l $f; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } }; php backend/tests/plan_referral_rewards_test.php`

Expected: Zero syntax errors, all assertions pass.

- [ ] **Step 5: Commit Task 3**

```powershell
git add backend/api/v1/services/plan-referral-rewards.php backend/api/v1/controllers/UserController.php backend/api/v1/controllers/AdminContentController.php backend/api/v1/controllers/admin.routes.php backend/tests/plan_referral_rewards_test.php
git commit -m "feat: expose admin and user plan-wise referral reward endpoints"
```

---

### Task 4: Frontend Shared Helpers, API Types & Synchronized Demo Store

**Files:**
- Create: `src/lib/plan-referral-rewards.ts`
- Modify: `src/lib/api.ts:84-154,190-198`
- Modify: `src/lib/demo-store.tsx:6-55,117-153`
- Create: `src/test/plan-referral-rewards.test.ts`

**Interfaces:**
- Produces in `src/lib/plan-referral-rewards.ts`:
  - `PlanReferralConfig = { enabled: boolean; reward1: number; reward2: number; reward3: number }`
  - `validatePlanReferralConfig(cfg: PlanReferralConfig): Partial<Record<"reward1" | "reward2" | "reward3", string>>`
  - `referralOrdinalLabel(pos: number): "1st" | "2nd" | "3rd"`
  - `computeCycleSlot(eligibleCount: number): { cycleNumber: number; currentCycleCount: number; completedCycles: number; nextPosition: 1 | 2 | 3 }`
  - `istDateString(date?: Date): string`
- Produces in `src/lib/api.ts`:
  - `ApiPlanReferralConfig`, `ApiAdminPlanReferralRow`, `ApiAdminPlanReferralAward`, `ApiAdminPlanReferralsDashboard`, `ApiUserPlanReferral`, `ApiUserPlanReferralSummary`
  - `api.adminUpdatePlanReferrals(planId: string, body: ApiPlanReferralConfig)`
  - `invalidatePlanReferralQueries(qc: QueryClient)` invalidating `["admin-referrals"]`, `["admin-plans"]`, `["plans"]`, `["me-referrals"]`
- Produces in `src/lib/demo-store.tsx`:
  - `DemoPlan.referralRewards: ApiPlanReferralConfig`
  - `DemoPlanReferralAward` state & `updatePlanReferralConfig(planId, cfg)` action

- [ ] **Step 1: Write failing Vitest tests in `src/test/plan-referral-rewards.test.ts`**

Create `src/test/plan-referral-rewards.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import {
  computeCycleSlot,
  istDateString,
  referralOrdinalLabel,
  validatePlanReferralConfig,
} from "@/lib/plan-referral-rewards";

describe("plan referral reward helpers", () => {
  it("computes cycle slots 1 -> 2 -> 3 -> reset cleanly", () => {
    expect(computeCycleSlot(0)).toEqual({ cycleNumber: 1, currentCycleCount: 0, completedCycles: 0, nextPosition: 1 });
    expect(computeCycleSlot(1)).toEqual({ cycleNumber: 1, currentCycleCount: 1, completedCycles: 0, nextPosition: 2 });
    expect(computeCycleSlot(2)).toEqual({ cycleNumber: 1, currentCycleCount: 2, completedCycles: 0, nextPosition: 3 });
    expect(computeCycleSlot(3)).toEqual({ cycleNumber: 2, currentCycleCount: 0, completedCycles: 1, nextPosition: 1 });
    expect(computeCycleSlot(4)).toEqual({ cycleNumber: 2, currentCycleCount: 1, completedCycles: 1, nextPosition: 2 });
  });

  it("formats IST calendar date correctly across UTC midnight boundary", () => {
    expect(istDateString(new Date("2026-12-06T18:29:59Z"))).toBe("2026-12-06");
    expect(istDateString(new Date("2026-12-06T18:30:00Z"))).toBe("2026-12-07");
  });

  it("validates enabled vs disabled plan reward configs", () => {
    expect(validatePlanReferralConfig({ enabled: true, reward1: 50, reward2: 75, reward3: 100 })).toEqual({});
    expect(validatePlanReferralConfig({ enabled: true, reward1: 50, reward2: 0, reward3: 100 })).toEqual({
      reward2: "Enter an amount of at least ₹1",
    });
    expect(validatePlanReferralConfig({ enabled: false, reward1: 0, reward2: 75, reward3: 0 })).toEqual({});
    expect(validatePlanReferralConfig({ enabled: false, reward1: -5, reward2: 10, reward3: 20 })).toEqual({
      reward1: "Enter a whole number from ₹0 to ₹10,00,000",
    });
  });

  it("maps cycle position to ordinal labels", () => {
    expect(referralOrdinalLabel(1)).toBe("1st");
    expect(referralOrdinalLabel(2)).toBe("2nd");
    expect(referralOrdinalLabel(3)).toBe("3rd");
  });
});
```

- [ ] **Step 2: Run test to verify failure**

Run: `npx vitest run src/test/plan-referral-rewards.test.ts`  
Expected: FAIL (`Cannot find module '@/lib/plan-referral-rewards'`).

- [ ] **Step 3: Create `src/lib/plan-referral-rewards.ts`, update `src/lib/api.ts`, and update `src/lib/demo-store.tsx`**

Create `src/lib/plan-referral-rewards.ts`:

```ts
export const PLAN_REFERRAL_MAX_INR = 1_000_000;

export type PlanReferralConfig = {
  enabled: boolean;
  reward1: number;
  reward2: number;
  reward3: number;
};

export type PlanReferralValidationErrors = Partial<Record<"reward1" | "reward2" | "reward3", string>>;

export function emptyPlanReferralConfig(): PlanReferralConfig {
  return { enabled: false, reward1: 0, reward2: 0, reward3: 0 };
}

export function referralOrdinalLabel(position: number): "1st" | "2nd" | "3rd" {
  if (position === 2) return "2nd";
  if (position === 3) return "3rd";
  return "1st";
}

export function computeCycleSlot(eligibleCount: number): {
  cycleNumber: number;
  currentCycleCount: number;
  completedCycles: number;
  nextPosition: 1 | 2 | 3;
} {
  const safe = Math.max(0, Math.floor(eligibleCount));
  const rem = safe % 3;
  return {
    cycleNumber: Math.floor(safe / 3) + 1,
    currentCycleCount: rem,
    completedCycles: Math.floor(safe / 3),
    nextPosition: (rem + 1) as 1 | 2 | 3,
  };
}

export function istDateString(date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const year = parts.find(p => p.type === "year")?.value ?? "1970";
  const month = parts.find(p => p.type === "month")?.value ?? "01";
  const day = parts.find(p => p.type === "day")?.value ?? "01";
  return `${year}-${month}-${day}`;
}

export function validatePlanReferralConfig(cfg: PlanReferralConfig): PlanReferralValidationErrors {
  const errs: PlanReferralValidationErrors = {};
  for (const key of ["reward1", "reward2", "reward3"] as const) {
    const val = cfg[key];
    if (!Number.isInteger(val) || val < 0 || val > PLAN_REFERRAL_MAX_INR) {
      errs[key] = "Enter a whole number from ₹0 to ₹10,00,000";
    } else if (cfg.enabled && val < 1) {
      errs[key] = "Enter an amount of at least ₹1";
    }
  }
  return errs;
}
```

Update `src/lib/api.ts`:
1. Add types near line 85 & update `ApiPlan`, `ApiReferrals`, `ApiAdminReferrals`:
```ts
export type ApiPlanReferralConfig = { enabled: boolean; reward1: number; reward2: number; reward3: number };
export type ApiPlan = { id: string; name: string; icon: "zap" | "star" | "crown" | "gem"; imageUrl?: string | null; price: number; daily: number; duration: number; validity: string; description: string; status: "active" | "inactive"; sortOrder?: number; referralRewards?: ApiPlanReferralConfig };
```
```ts
export type ApiUserPlanReferralSummary = {
  todayDate: string;
  todayEligibleReferrals: number;
  todayCompletedCycles: number;
  todayEarnings: number;
  totalEligibleReferrals: number;
  totalCompletedCycles: number;
  totalEarnings: number;
};
export type ApiUserPlanReferral = {
  planId: string;
  planName: string;
  planPrice: number;
  enabled: boolean;
  reward1: number;
  reward2: number;
  reward3: number;
  todayEligibleReferrals: number;
  todayCompletedCycles: number;
  currentCycleCount: number;
  nextPosition: 1 | 2 | 3;
  nextReward: number;
  todayEarnings: number;
  totalEligibleReferrals: number;
  totalCompletedCycles: number;
  totalEarnings: number;
};
```
Update `ApiReferrals`: add `planReferralSummary?: ApiUserPlanReferralSummary; planReferrals?: ApiUserPlanReferral[];`.
Add admin types & update `ApiAdminReferrals`:
```ts
export type ApiAdminPlanReferralRow = {
  planId: string;
  planName: string;
  planStatus: "active" | "inactive";
  planPrice: number;
  enabled: boolean;
  reward1: number;
  reward2: number;
  reward3: number;
  todayEligibleReferrals: number;
  todayCompletedCycles: number;
  todayEarnings: number;
  totalEligibleReferrals: number;
  totalCompletedCycles: number;
  totalEarnings: number;
};
export type ApiAdminPlanReferralAward = {
  id: string;
  planId: string;
  planName: string;
  referrerId: string;
  referrerName: string;
  referredId: string;
  referredName: string;
  investmentId: string;
  rewardDate: string;
  cycleNumber: number;
  positionInCycle: 1 | 2 | 3;
  rewardAmount: number;
  createdAt: string | null;
};
export type ApiAdminPlanReferralsDashboard = {
  todayDate: string;
  summary: {
    todayEligibleReferrals: number;
    todayCompletedCycles: number;
    todayRewardEarnings: number;
    totalEligibleReferrals: number;
    totalCompletedCycles: number;
    totalRewardEarnings: number;
    enabledPlansCount: number;
  };
  plans: ApiAdminPlanReferralRow[];
  recentAwards: ApiAdminPlanReferralAward[];
};
```
Update `ApiAdminReferrals` (`referrals` item adds `reward?: number;`, top-level adds `planReferralRewards?: ApiAdminPlanReferralsDashboard;`).
2. Add helper on `api` / module exports:
```ts
export function invalidatePlanReferralQueries(qc: QueryClient) {
  for (const key of ["admin-referrals", "admin-plans", "plans", "me-referrals"]) {
    void qc.invalidateQueries({ queryKey: [key] });
  }
}
```
And `adminUpdatePlanReferrals(planId: string, body: ApiPlanReferralConfig)` on `api`:
```ts
  adminUpdatePlanReferrals: (planId: string, body: ApiPlanReferralConfig) =>
    request<{ planReferral: ApiPlanReferralConfig & { planId: string; planName: string } }>("PUT", `/admin/plan-referrals/${planId}`, body),
```

Update `src/lib/demo-store.tsx`:
- Add `referralRewards?: PlanReferralConfig` onto `DemoPlan`.
- Add `DemoPlanReferralAward` type (`id`, `planId`, `referrerId`, `referredId`, `rewardDate`, `cycleNumber`, `positionInCycle`, `rewardAmount`, `createdAt`).
- In `seed()`, seed illustrative referral configs for demo prototype exploration on PL1–PL4 (`PL1: 50/75/100`, `PL2: 100/150/200`, `PL3: 150/200/300`, `PL4: 200/300/500`, enabled) plus sample `planReferralAwards` referencing demo users & `istDateString()`.
- Add `updatePlanReferralConfig: (planId: string, cfg: PlanReferralConfig) => up(...)` action in `useDemoCore()` so editing in `/admin/referrals` or `/admin/plans` updates `/team` and `/admin/referrals` immediately in demo mode.

- [ ] **Step 4: Run Vitest & TypeScript check**

Run: `npx vitest run src/test/plan-referral-rewards.test.ts; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npx tsc --noEmit`  
Expected: All unit tests pass with zero TypeScript errors.

- [ ] **Step 5: Commit Task 4**

```powershell
git add src/lib/plan-referral-rewards.ts src/lib/api.ts src/lib/demo-store.tsx src/test/plan-referral-rewards.test.ts
git commit -m "feat: add frontend types, helpers, and demo store sync for plan referral rewards"
```

---

### Task 5: Admin Panel UI (`/admin/plans` & `/admin/referrals`)

**Files:**
- Modify: `src/routes/admin.plans.tsx`
- Modify: `src/routes/admin.referrals.tsx`
- Create: `src/test/admin-plan-referrals.test.tsx`

**Interfaces:**
- Consumes: `api.adminUpdatePlanReferrals()`, `invalidatePlanReferralQueries()`, `validatePlanReferralConfig()`, `Switch` (`@/components/ui/switch`), `useDemo().updatePlanReferralConfig()`
- Produces: exported `Referrals` component in `src/routes/admin.referrals.tsx` (in addition to `Route`) for direct Vitest RTL testing

- [ ] **Step 1: Write failing Vitest test `src/test/admin-plan-referrals.test.tsx`**

Create `src/test/admin-plan-referrals.test.tsx`:

```tsx
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { Referrals } from "@/routes/admin.referrals";

const getMock = vi.fn();
const updatePlanRefMock = vi.fn();
const toastSuccess = vi.fn();
const toastError = vi.fn();

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => () => ({}),
}));

vi.mock("@/components/pb/shell", () => ({
  meta: () => ({}),
}));

vi.mock("@/lib/demo-store", () => ({
  fmtDate: (v: string) => v,
  useDemo: () => ({
    users: [],
    plans: [],
    planReferralAwards: [],
    updatePlanReferralConfig: vi.fn(),
  }),
}));

vi.mock("@/lib/api", () => ({
  apiConfigured: () => true,
  errMessage: (e: unknown, fallback = "Failed") => (e instanceof Error ? e.message : fallback),
  invalidatePlanReferralQueries: vi.fn(),
  api: {
    get: (...args: unknown[]) => getMock(...args),
    post: vi.fn(),
    put: vi.fn(),
    adminUpdatePlanReferrals: (...args: unknown[]) => updatePlanRefMock(...args),
  },
}));

vi.mock("sonner", () => ({
  toast: { success: (...args: unknown[]) => toastSuccess(...args), error: (...args: unknown[]) => toastError(...args) },
}));

function renderWithQuery(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("Admin Referrals Plan-Wise Config & Analytics", () => {
  it("renders plan-wise KPIs, grouped breakdown, and saves updated 1st/2nd/3rd tiers", async () => {
    getMock.mockImplementation((path: string) => {
      if (path.startsWith("/admin/users")) return Promise.resolve({ items: [] });
      return Promise.resolve({
        codes: [],
        referrals: [],
        topReferrers: [],
        weekly: { label: "Mon–Sun", users: [] },
        stats: { total: 4, active: 3, codes: 1 },
        planReferralRewards: {
          todayDate: "2026-12-06",
          summary: {
            todayEligibleReferrals: 4,
            todayCompletedCycles: 1,
            todayRewardEarnings: 275,
            totalEligibleReferrals: 10,
            totalCompletedCycles: 3,
            totalRewardEarnings: 700,
            enabledPlansCount: 1,
          },
          plans: [
            {
              planId: "1",
              planName: "Basic Plan",
              planStatus: "active",
              planPrice: 100,
              enabled: true,
              reward1: 50,
              reward2: 75,
              reward3: 100,
              todayEligibleReferrals: 4,
              todayCompletedCycles: 1,
              todayEarnings: 275,
              totalEligibleReferrals: 10,
              totalCompletedCycles: 3,
              totalEarnings: 700,
            },
          ],
          recentAwards: [
            {
              id: "1",
              planId: "1",
              planName: "Basic Plan",
              referrerId: "PB1",
              referrerName: "Riyaj",
              referredId: "PB2",
              referredName: "Asha",
              investmentId: "INV1",
              rewardDate: "2026-12-06",
              cycleNumber: 1,
              positionInCycle: 1,
              rewardAmount: 50,
              createdAt: "2026-12-06T08:00:00Z",
            },
          ],
        },
      });
    });
    updatePlanRefMock.mockResolvedValue({ planReferral: { planId: "1", enabled: true, reward1: 80, reward2: 75, reward3: 100 } });

    renderWithQuery(<Referrals />);

    expect(await screen.findByText("Today's Reward Payouts")).toBeTruthy();
    expect(screen.getByText("₹275")).toBeTruthy();
    expect(screen.getByText("₹700")).toBeTruthy();
    expect(screen.getByText(/Cycle #1 · 1\/3/)).toBeTruthy();

    const firstTierInputs = screen.getAllByLabelText("Basic Plan 1st Referral");
    fireEvent.change(firstTierInputs[0]!, { target: { value: "80" } });
    const saveButtons = screen.getAllByRole("button", { name: "Save Basic Plan referral rewards" });
    fireEvent.click(saveButtons[0]!);

    await waitFor(() => {
      expect(updatePlanRefMock).toHaveBeenCalledWith("1", { enabled: true, reward1: 80, reward2: 75, reward3: 100 });
    });

    // Attempting invalid 0 reward while enabled blocks submission client-side
    fireEvent.change(firstTierInputs[0]!, { target: { value: "0" } });
    fireEvent.click(saveButtons[0]!);
    expect(updatePlanRefMock).toHaveBeenCalledTimes(1);
    expect(toastError).toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Run test to verify failure**

Run: `npx vitest run src/test/admin-plan-referrals.test.tsx`  
Expected: FAIL (`Referrals` not exported / matrix elements missing).

- [ ] **Step 3: Update `src/routes/admin.plans.tsx`**

- Add `referralRewards: p.referralRewards ?? emptyPlanReferralConfig()` to `blank` & `PlanForm` state.
- Render compact pill on `PlanCard` and `Plans Table` showing `Referral: ₹50 / ₹75 / ₹100` when enabled or `Referral Off` when disabled.
- Inside `PlanForm` dialog: add **Referral Rewards (Daily 1st / 2nd / 3rd)** block with `<Switch checked={refCfg.enabled} ... />` and 3 numeric inputs (`reward1`, `reward2`, `reward3`). Validate with `validatePlanReferralConfig(refCfg)` before submitting, send `referralRewards: refCfg` in `POST /admin/plans` and `PUT /admin/plans/${plan.id}`, and call `invalidatePlanReferralQueries(qc)`.

- [ ] **Step 4: Update `src/routes/admin.referrals.tsx`**

- Export `export function Referrals()` cleanly (keep `component: Referrals` on `Route`).
- Compute `planRefDashboard` from `apiQ.data?.planReferralRewards` in real API mode, or derive grouped stats from `d.plans` + `d.planReferralAwards` in Demo mode.
- Render a dedicated **Plan-Wise Referral Rewards KPI Grid** (4 `StatCard`s: `Today's Eligible Referrals`, `Today's Completed Cycles`, `Today's Reward Payouts`, `Total Plan Referral Earnings`).
- Add **Plan-Wise Referral Reward Configuration & Breakdown** `<Section>` with a local `PlanReferralRowEditor` row/card subcomponent holding `{ enabled, reward1, reward2, reward3 }` draft state synced from props on save, `<Switch />`, 3 inputs, `Save` button, inline per-row validation error display, and grouped metrics (`Today Eligible`, `Completed Cycles`, `Today Earnings`, `Total Earnings`), responsive across desktop `Table` + mobile cards.
- Add **Recent Plan Referral Awards** `<Section>` showing award date/time, referrer, invited user, plan name, cycle/slot badge (`Cycle #1 · 2/3`), and credited `₹` reward.
- Update Referral History `Reward` column and remove hardcoded `"Demo Rewards Shown"` / `"Rewards are display values only"` wording when `real === true` (replacing static KPI with live `Total Plan Earnings` or active referral metrics cleanly).

- [ ] **Step 5: Run Vitest RTL test + TypeScript check**

Run: `npx vitest run src/test/admin-plan-referrals.test.tsx; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npx tsc --noEmit`  
Expected: PASS.

- [ ] **Step 6: Commit Task 5**

```powershell
git add src/routes/admin.plans.tsx src/routes/admin.referrals.tsx src/test/admin-plan-referrals.test.tsx
git commit -m "feat: add plan-wise referral reward config and analytics in admin panel"
```

---

### Task 6: User Team Dashboard (`/team`) & Final Verification

**Files:**
- Modify: `src/routes/team.tsx`
- Create: `src/test/team-plan-referrals.test.tsx`

**Interfaces:**
- Consumes: `api.get<ApiReferrals>("/me/referrals")`, `useOptionalDemo()`, `referralOrdinalLabel()`, `computeCycleSlot()`, `inr()`
- Produces: exported `Team` component in `src/routes/team.tsx` displaying live user-scoped plan-wise referral schedules, IST daily cycle progress, completed cycles, and total earnings

- [ ] **Step 1: Write failing Vitest test `src/test/team-plan-referrals.test.tsx`**

Create `src/test/team-plan-referrals.test.tsx`:

```tsx
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { Team } from "@/routes/team";

const getMock = vi.fn();

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => () => ({}),
  Link: ({ children, to }: { children: ReactNode; to: string }) => <a href={to}>{children}</a>,
}));

vi.mock("@/components/pb/shell", () => ({
  PageBar: ({ title }: { title: string }) => <h1>{title}</h1>,
  MobileShell: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  meta: () => ({}),
}));

vi.mock("@/lib/demo-store", () => ({
  fmtDate: (v: string) => v,
  useOptionalDemo: () => null,
}));

vi.mock("@/lib/api", () => ({
  ApiError: class extends Error {
    constructor(public status: number, public code: string, message: string) {
      super(message);
    }
  },
  apiConfigured: () => true,
  api: {
    get: (...args: unknown[]) => getMock(...args),
  },
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

function renderWithQuery(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("User /team Plan-Wise Referral Dashboard", () => {
  it("renders per-plan 1st/2nd/3rd rewards, live today cycle progress, and completed cycles", async () => {
    getMock.mockResolvedValue({
      inviteCode: "PB50RK",
      invitedBy: null,
      bonusEarned: 375,
      teamIncome: 375,
      referrals: [],
      planReferralSummary: {
        todayDate: "2026-12-06",
        todayEligibleReferrals: 4,
        todayCompletedCycles: 1,
        todayEarnings: 275,
        totalEligibleReferrals: 7,
        totalCompletedCycles: 2,
        totalEarnings: 500,
      },
      planReferrals: [
        {
          planId: "1",
          planName: "Basic Plan",
          planPrice: 100,
          enabled: true,
          reward1: 50,
          reward2: 75,
          reward3: 100,
          todayEligibleReferrals: 4,
          todayCompletedCycles: 1,
          currentCycleCount: 1,
          nextPosition: 2,
          nextReward: 75,
          todayEarnings: 275,
          totalEligibleReferrals: 7,
          totalCompletedCycles: 2,
          totalEarnings: 500,
        },
        {
          planId: "2",
          planName: "Silver Plan",
          planPrice: 500,
          enabled: true,
          reward1: 100,
          reward2: 150,
          reward3: 200,
          todayEligibleReferrals: 3,
          todayCompletedCycles: 1,
          currentCycleCount: 0,
          nextPosition: 1,
          nextReward: 100,
          todayEarnings: 450,
          totalEligibleReferrals: 3,
          totalCompletedCycles: 1,
          totalEarnings: 450,
        },
      ],
    });

    renderWithQuery(<Team />);

    expect(await screen.findByText("Basic Plan")).toBeTruthy();
    expect(screen.getByText("1/3 today")).toBeTruthy();
    expect(screen.getByText("0/3 today")).toBeTruthy();
    expect(screen.getByText(/Next: 2nd = ₹75/)).toBeTruthy();
    expect(screen.getByText(/Next: 1st = ₹100/)).toBeTruthy();
    expect(screen.getByText(/Completed cycles: 1 today · 2 total/)).toBeTruthy();
    expect(screen.queryByText("₹100 + ₹150 + ₹200")).toBeNull();
  });

  it("shows empty fallback without hardcoded promo amounts when no plans are enabled", async () => {
    getMock.mockResolvedValue({
      inviteCode: "PB50RK",
      invitedBy: null,
      bonusEarned: 0,
      teamIncome: 0,
      referrals: [],
      planReferralSummary: {
        todayDate: "2026-12-06",
        todayEligibleReferrals: 0,
        todayCompletedCycles: 0,
        todayEarnings: 0,
        totalEligibleReferrals: 0,
        totalCompletedCycles: 0,
        totalEarnings: 0,
      },
      planReferrals: [],
    });

    renderWithQuery(<Team />);

    expect(await screen.findByText(/Plan referral rewards are not active right now/i)).toBeTruthy();
    expect(screen.queryByText("₹100 + ₹150 + ₹200")).toBeNull();
  });
});
```

- [ ] **Step 2: Run test to verify failure**

Run: `npx vitest run src/test/team-plan-referrals.test.tsx`  
Expected: FAIL (`Team` not exported / still renders hardcoded `"₹100 + ₹150 + ₹200"`).

- [ ] **Step 3: Update `src/routes/team.tsx`**

- Export `export function Team()`.
- Read `demo = useOptionalDemo()`. When `!real && demo`, derive user's invite code, referred members, `planReferralSummary`, and `planReferrals` dynamically from `demo.plans`, `demo.users`, and `demo.planReferralAwards` (falling back safely if `demo` is null).
- Replace the hardcoded `"₹100 + ₹150 + ₹200"` line inside the Invite banner with dynamic copy reflecting active referral rewards (e.g., max/top reward summary from `planReferrals` or `"Invite Friends & Earn Plan Referral Rewards"` when enabled plans exist, or `"Invite Friends & Earn Daily Commissions"` if none enabled), keeping the `Copy Referral Link` button intact.
- Add **Plan-Wise Referral Rewards** `<section>` right above `Referred Members`:
  - 3-column summary row (`Today Eligible`, `Completed Cycles`, `Plan Rewards`).
  - Subheading noting `Daily cycle resets at 12:00 AM IST` (`todayDate`).
  - Per-plan cards showing:
    - Plan header (`planName` + `inr(planPrice)`) and `nextPosition` badge (`Next: 2nd = ₹75` when enabled, or `Paused` if user has historical earnings on a disabled plan).
    - 3-tile tier strip (`1st`, `2nd`, `3rd` with active next tier highlighted cleanly via ring/accent).
    - Today progress (`currentCycleCount/3 today`, progress bar, `completedCycles` today & total) + earned (`Today ₹... · Total ₹...`).
  - Fallback empty card if `planReferrals.length === 0`.

- [ ] **Step 4: Run full frontend & backend verification suite**

Run every verification command cleanly and inspect full output:
1. PHP syntax & all unit tests:
   ```powershell
   Get-ChildItem backend/api/v1 -Recurse -Filter "*.php" | ForEach-Object { php -l $_.FullName; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } }
   php backend/tests/plan_referral_rewards_test.php; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
   php backend/tests/joining_bonus_test.php; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
   ```
   Also run `php backend/tests/plan_referral_rewards_test.php --with-db` if isolated MySQL test instance is available (or verify local MySQL availability).
2. Frontend Vitest, TypeScript, ESLint, Production Build:
   ```powershell
   npm test; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
   npx tsc --noEmit; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
   npm run lint; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
   npm run build; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
   ```

Expected: All PHP checks, all Vitest suites, `tsc --noEmit`, ESLint, and Vite production build succeed with 0 errors and 0 warnings/failures.

- [ ] **Step 5: Commit Task 6**

```powershell
git add src/routes/team.tsx src/test/team-plan-referrals.test.tsx
git commit -m "feat: display user plan-wise referral rewards and daily cycles on Team screen"
```
