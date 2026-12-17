-- Widen user_profiles.avatar_url to match 500-char image URL support
ALTER TABLE user_profiles
  MODIFY COLUMN avatar_url VARCHAR(500) NULL;

