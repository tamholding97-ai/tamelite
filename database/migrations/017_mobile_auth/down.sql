DROP TABLE IF EXISTS member_password_resets;
DROP TABLE IF EXISTS member_sessions;
ALTER TABLE members
  DROP COLUMN IF EXISTS password_changed_at,
  DROP COLUMN IF EXISTS last_login_at,
  DROP COLUMN IF EXISTS google_sub;
