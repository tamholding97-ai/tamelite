DROP INDEX IF EXISTS idx_notifications_push_retry;
ALTER TABLE notifications DROP COLUMN IF EXISTS push_attempts;
