DROP TABLE IF EXISTS admin_password_resets;
ALTER TABLE users DROP COLUMN IF EXISTS password_changed_at;
