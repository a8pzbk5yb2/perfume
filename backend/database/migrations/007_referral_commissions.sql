-- Import before deploying the updated ledger.php. No historical earnings are replayed.
CREATE TABLE IF NOT EXISTS referral_commissions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  investment_id BIGINT UNSIGNED NOT NULL,
  earning_day SMALLINT UNSIGNED NOT NULL,
  source_user_id BIGINT UNSIGNED NOT NULL,
  beneficiary_user_id BIGINT UNSIGNED NOT NULL,
  level ENUM('B','C','D') NOT NULL,
  rate_percent TINYINT UNSIGNED NOT NULL,
  daily_earning_paise BIGINT UNSIGNED NOT NULL,
  amount_paise BIGINT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_referral_earning_level (investment_id, earning_day, level),
  KEY ix_commission_beneficiary (beneficiary_user_id, created_at),
  KEY ix_commission_source (source_user_id, created_at),
  CONSTRAINT fk_commission_investment FOREIGN KEY (investment_id) REFERENCES investments(id),
  CONSTRAINT fk_commission_source FOREIGN KEY (source_user_id) REFERENCES users(id),
  CONSTRAINT fk_commission_beneficiary FOREIGN KEY (beneficiary_user_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;