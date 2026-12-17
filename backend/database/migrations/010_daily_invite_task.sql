-- New rewards only: existing referral/wallet history is not rewritten.
CREATE TABLE IF NOT EXISTS daily_invite_progress (
  referrer_user_id BIGINT UNSIGNED NOT NULL,
  reward_date DATE NOT NULL,
  valid_count INT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (referrer_user_id, reward_date),
  FOREIGN KEY (referrer_user_id) REFERENCES users(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS daily_invite_rewards (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  referred_user_id BIGINT UNSIGNED NOT NULL UNIQUE,
  referrer_user_id BIGINT UNSIGNED NOT NULL,
  investment_id BIGINT UNSIGNED NOT NULL UNIQUE,
  reward_date DATE NOT NULL,
  ordinal INT UNSIGNED NOT NULL,
  amount_paise BIGINT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_invite_day_position (referrer_user_id, reward_date, ordinal),
  FOREIGN KEY (referred_user_id) REFERENCES users(id),
  FOREIGN KEY (referrer_user_id) REFERENCES users(id),
  FOREIGN KEY (investment_id) REFERENCES investments(id)
) ENGINE=InnoDB;