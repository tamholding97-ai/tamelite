DROP TABLE IF EXISTS member_app_sessions;
DROP INDEX IF EXISTS idx_members_app_time;
DROP INDEX IF EXISTS idx_members_last_active;
ALTER TABLE members DROP COLUMN IF EXISTS app_time_seconds, DROP COLUMN IF EXISTS last_active_at;
