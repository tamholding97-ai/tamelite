-- Push notifications: how many times a notification was pushed. One that failed (e.g. a network
-- error) or got stuck (the server restarted while sending) is tried again by the hourly job, up to
-- 3 attempts within 6 hours of being created.
ALTER TABLE notifications ADD COLUMN push_attempts INT NOT NULL DEFAULT 0;
UPDATE notifications SET push_attempts = 1 WHERE push_status <> 'pending';
CREATE INDEX idx_notifications_push_retry ON notifications (created_at) WHERE push_status IN ('pending', 'failed');
