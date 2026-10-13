-- Only for development (fails while a broadcast went to a segment)
DROP INDEX idx_member_usage_time;
DROP INDEX idx_member_recent_searches_no_results;
ALTER TABLE notification_broadcasts DROP CONSTRAINT notification_broadcasts_segment_check;
ALTER TABLE notification_broadcasts DROP COLUMN audience_segment;
ALTER TABLE notification_broadcasts DROP CONSTRAINT notification_broadcasts_audience_check;
ALTER TABLE notification_broadcasts ADD CONSTRAINT notification_broadcasts_audience_check CHECK (audience IN ('all', 'card_type', 'member'));
