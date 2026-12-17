-- Add optional product image URL to plans and store ImgBB upload metadata.
ALTER TABLE plans ADD COLUMN image_url VARCHAR(500) NULL AFTER icon;

CREATE TABLE IF NOT EXISTS uploaded_images (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  provider VARCHAR(24) NOT NULL DEFAULT 'imgbb',
  url VARCHAR(500) NOT NULL,
  display_url VARCHAR(500) NOT NULL,
  url_viewer VARCHAR(500) NOT NULL DEFAULT '',
  delete_url VARCHAR(500) NOT NULL DEFAULT '',
  width INT UNSIGNED NOT NULL DEFAULT 0,
  height INT UNSIGNED NOT NULL DEFAULT 0,
  size_bytes INT UNSIGNED NOT NULL DEFAULT 0,
  uploaded_by_admin_id BIGINT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY ix_ui_admin (uploaded_by_admin_id),
  CONSTRAINT fk_ui_admin FOREIGN KEY (uploaded_by_admin_id) REFERENCES admin_users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

