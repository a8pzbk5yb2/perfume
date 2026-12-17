-- 015_plan_referral_rewards.sql: Plan-wise 1st/2nd/3rd daily IST referral reward config, cycle progress, and audit awards.

CREATE TABLE IF NOT EXISTS plan_referral_rewards (
  plan_id BIGINT UNSIGNED NOT NULL,
  enabled TINYINT(1) NOT NULL DEFAULT 0,
  reward_1_paise BIGINT UNSIGNED NOT NULL DEFAULT 0,
  reward_2_paise BIGINT UNSIGNED NOT NULL DEFAULT 0,
  reward_3_paise BIGINT UNSIGNED NOT NULL DEFAULT 0,
  updated_by_admin_id BIGINT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (plan_id),
  CONSTRAINT fk_plan_ref_rewards_plan FOREIGN KEY (plan_id) REFERENCES plans(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS plan_referral_progress (
  referrer_user_id BIGINT UNSIGNED NOT NULL,
  plan_id BIGINT UNSIGNED NOT NULL,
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
  referrer_user_id BIGINT UNSIGNED NOT NULL,
  referred_user_id BIGINT UNSIGNED NOT NULL,
  plan_id BIGINT UNSIGNED NOT NULL,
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
