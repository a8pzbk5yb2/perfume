-- First-investment ₹110 joining bonus: once per user, protected by PRIMARY KEY and UNIQUE investment constraint.
CREATE TABLE IF NOT EXISTS joining_bonuses (
  user_id BIGINT UNSIGNED PRIMARY KEY,
  investment_id BIGINT UNSIGNED NOT NULL UNIQUE,
  amount_paise BIGINT UNSIGNED NOT NULL,
  tx_ref VARCHAR(32) NOT NULL DEFAULT '',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_jb_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_jb_investment FOREIGN KEY (investment_id) REFERENCES investments(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

ALTER TABLE wallet_transactions
  MODIFY COLUMN type ENUM('deposit','withdrawal','investment','earning','task','referral','refund','admin_adjust','joining_bonus') NOT NULL;

