-- Import after 007. No original earnings, investments or wallet balances are changed.
CREATE TABLE historical_commission_policies (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 name VARCHAR(120) NOT NULL, from_date DATE NOT NULL, to_date DATE NOT NULL,
 feature_started_at DATETIME NOT NULL,
 rates JSON NOT NULL, evidence TEXT NOT NULL,
 hierarchy_basis VARCHAR(40) NOT NULL DEFAULT 'verified_existing_edges',
 status ENUM('draft','approved') NOT NULL DEFAULT 'draft',
 created_by BIGINT UNSIGNED NOT NULL, approved_by BIGINT UNSIGNED NULL,
 created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, approved_at DATETIME NULL,
 FOREIGN KEY (created_by) REFERENCES admin_users(id), FOREIGN KEY (approved_by) REFERENCES admin_users(id),
 CHECK (from_date <= to_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE historical_commission_batches (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 policy_id BIGINT UNSIGNED NOT NULL, snapshot_hash CHAR(64) NOT NULL,
 status ENUM('preview','credited') NOT NULL DEFAULT 'preview',
 created_by BIGINT UNSIGNED NOT NULL, credited_by BIGINT UNSIGNED NULL,
 created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, credited_at DATETIME NULL,
 FOREIGN KEY (policy_id) REFERENCES historical_commission_policies(id),
 FOREIGN KEY (created_by) REFERENCES admin_users(id), FOREIGN KEY (credited_by) REFERENCES admin_users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE historical_commission_items (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 batch_id BIGINT UNSIGNED NOT NULL, investment_id BIGINT UNSIGNED NOT NULL,
 earning_day SMALLINT UNSIGNED NOT NULL, earning_at DATETIME NOT NULL,
 source_user_id BIGINT UNSIGNED NOT NULL, beneficiary_user_id BIGINT UNSIGNED NOT NULL,
 level ENUM('B','C','D') NOT NULL, rate_percent TINYINT UNSIGNED NOT NULL,
 daily_earning_paise BIGINT UNSIGNED NOT NULL, expected_paise BIGINT UNSIGNED NOT NULL,
 credited_paise BIGINT UNSIGNED NOT NULL, missing_paise BIGINT UNSIGNED NOT NULL,
 status ENUM('missing','credited','blocked') NOT NULL, reason VARCHAR(255) NOT NULL,
 UNIQUE KEY uq_batch_item (batch_id,investment_id,earning_day,level),
 FOREIGN KEY (batch_id) REFERENCES historical_commission_batches(id),
 FOREIGN KEY (investment_id) REFERENCES investments(id), FOREIGN KEY (source_user_id) REFERENCES users(id),
 FOREIGN KEY (beneficiary_user_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE promotional_reward_ledger (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 transaction_ref VARCHAR(64) NOT NULL UNIQUE,
 user_id BIGINT UNSIGNED NOT NULL, amount_paise BIGINT UNSIGNED NOT NULL,
 commission_id BIGINT UNSIGNED NOT NULL UNIQUE, recovery_item_id BIGINT UNSIGNED NOT NULL UNIQUE,
 approved_by BIGINT UNSIGNED NOT NULL, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY (user_id) REFERENCES users(id), FOREIGN KEY (commission_id) REFERENCES referral_commissions(id),
 FOREIGN KEY (recovery_item_id) REFERENCES historical_commission_items(id), FOREIGN KEY (approved_by) REFERENCES admin_users(id),
 CHECK (amount_paise > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
