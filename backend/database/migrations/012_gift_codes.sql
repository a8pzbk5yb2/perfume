-- Gift codes and atomic single-use-per-user redemptions crediting withdrawable wallets.
CREATE TABLE IF NOT EXISTS gift_codes (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  public_id VARCHAR(32) NOT NULL UNIQUE,
  code VARCHAR(40) NOT NULL UNIQUE,
  title VARCHAR(160) NOT NULL,
  reward_paise BIGINT UNSIGNED NOT NULL,
  max_uses INT UNSIGNED NULL,
  uses INT UNSIGNED NOT NULL DEFAULT 0,
  expires_at DATETIME NULL,
  status ENUM('active','paused') NOT NULL DEFAULT 'active',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS gift_code_redemptions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  gift_code_id BIGINT UNSIGNED NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  code VARCHAR(40) NOT NULL,
  title VARCHAR(160) NOT NULL,
  amount_paise BIGINT UNSIGNED NOT NULL,
  tx_ref VARCHAR(32) NOT NULL DEFAULT '',
  redeemed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_gift_code_user (gift_code_id, user_id),
  KEY idx_gift_redemptions_user (user_id, redeemed_at),
  CONSTRAINT fk_gcr_code FOREIGN KEY (gift_code_id) REFERENCES gift_codes(id) ON DELETE SET NULL,
  CONSTRAINT fk_gcr_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

ALTER TABLE wallet_transactions
  MODIFY COLUMN type ENUM('deposit','withdrawal','investment','earning','task','referral','refund','admin_adjust','joining_bonus','gift_code') NOT NULL;

