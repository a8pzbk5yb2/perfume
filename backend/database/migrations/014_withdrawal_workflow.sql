-- Import once after 005. Back up first and pause withdrawals during deployment.
ALTER TABLE wallets ADD COLUMN pending_withdrawal_paise BIGINT UNSIGNED NOT NULL DEFAULT 0;
ALTER TABLE bank_accounts
  MODIFY bank_name VARCHAR(1000) NOT NULL,
  MODIFY account_number VARCHAR(1000) NOT NULL,
  MODIFY account_name VARCHAR(1000) NOT NULL,
  MODIFY ifsc VARCHAR(1000) NOT NULL;
ALTER TABLE withdrawals
  MODIFY status VARCHAR(32) NOT NULL DEFAULT 'PENDING_ADMIN_APPROVAL',
  MODIFY bank_name VARCHAR(1000) NOT NULL,
  MODIFY account_number VARCHAR(1000) NOT NULL,
  MODIFY account_name VARCHAR(1000) NOT NULL,
  MODIFY ifsc VARCHAR(1000) NOT NULL,
  ADD COLUMN fee_basis_points SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  ADD COLUMN fee_paise BIGINT UNSIGNED NOT NULL DEFAULT 0,
  ADD COLUMN net_paise BIGINT UNSIGNED NOT NULL DEFAULT 0,
  ADD COLUMN earned_fee_paise BIGINT UNSIGNED NOT NULL DEFAULT 0,
  ADD COLUMN refunded_paise BIGINT UNSIGNED NOT NULL DEFAULT 0,
  ADD COLUMN request_key VARCHAR(64) NULL,
  ADD COLUMN request_fingerprint CHAR(64) NULL,
  ADD COLUMN gateway_transaction_id VARCHAR(128) NULL,
  ADD COLUMN payout_started_at DATETIME NULL,
  ADD COLUMN last_checked_at DATETIME NULL,
  ADD COLUMN updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  ADD UNIQUE KEY uq_withdrawal_request (user_id, request_key);
-- Existing requests retain zero fee; do not retroactively charge a new fee.
UPDATE withdrawals SET net_paise = amount_paise, status = CASE LOWER(status)
  WHEN 'pending' THEN 'PENDING_ADMIN_APPROVAL' WHEN 'processing' THEN 'PROCESSING'
  WHEN 'success' THEN 'SUCCESS' WHEN 'failed' THEN 'FAILED' WHEN 'rejected' THEN 'REJECTED'
  ELSE 'API_UNKNOWN' END;
UPDATE withdrawals SET refunded_paise = amount_paise WHERE status IN ('REJECTED','FAILED');
UPDATE wallets w SET pending_withdrawal_paise = COALESCE((SELECT SUM(amount_paise) FROM withdrawals r
  WHERE r.user_id = w.user_id AND r.status IN ('PENDING_ADMIN_APPROVAL','APPROVED','PROCESSING','API_UNKNOWN')),0);
ALTER TABLE withdrawals
  ADD CONSTRAINT ck_withdrawal_amounts CHECK (amount_paise > 0 AND net_paise > 0 AND fee_paise + net_paise = amount_paise AND fee_basis_points <= 10000),
  ADD CONSTRAINT ck_withdrawal_status CHECK (status IN ('PENDING_ADMIN_APPROVAL','REJECTED','APPROVED','PROCESSING','SUCCESS','FAILED','API_UNKNOWN')),
  ADD CONSTRAINT ck_withdrawal_final CHECK (earned_fee_paise <= fee_paise AND refunded_paise <= amount_paise AND (earned_fee_paise = 0 OR status = 'SUCCESS') AND (refunded_paise = 0 OR status IN ('FAILED','REJECTED')));
CREATE TABLE withdrawal_events (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  withdrawal_id BIGINT UNSIGNED NOT NULL,
  event_key VARCHAR(64) NOT NULL,
  status VARCHAR(32) NOT NULL,
  description VARCHAR(255) NOT NULL,
  admin_id BIGINT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_withdrawal_event (withdrawal_id,event_key),
  CONSTRAINT fk_we_withdrawal FOREIGN KEY (withdrawal_id) REFERENCES withdrawals(id),
  CONSTRAINT fk_we_admin FOREIGN KEY (admin_id) REFERENCES admin_users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE withdrawal_payout_attempts (
  withdrawal_id BIGINT UNSIGNED PRIMARY KEY,
  response_encrypted MEDIUMTEXT NULL,
  http_code SMALLINT UNSIGNED NULL,
  transport_error VARCHAR(100) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  responded_at DATETIME NULL,
  CONSTRAINT fk_wpa_withdrawal FOREIGN KEY (withdrawal_id) REFERENCES withdrawals(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
INSERT INTO withdrawal_events (withdrawal_id,event_key,status,description)
  SELECT id,'legacy',status,'Existing withdrawal migrated; original amounts preserved' FROM withdrawals;
INSERT INTO platform_settings (setting_key,setting_value) VALUES
 ('withdrawal_fee_enabled','1'),('withdrawal_fee_basis_points','500'),
 ('withdrawal_min_paise','10000'),('withdrawal_max_paise','50000000')
 ON DUPLICATE KEY UPDATE setting_key=VALUES(setting_key);
UPDATE platform_settings SET setting_value='FruitGo' WHERE setting_key='site_name' AND setting_value IN ('PowerBank','Fruitgo');