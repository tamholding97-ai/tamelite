-- Member insights in the dashboard: segments of members (inactive, membership ending, never redeemed,
-- top savers) a message can be sent to, searches that found nothing, and active members per day.

-- A broadcast can go to a segment of members (worked out when it's sent)
ALTER TABLE notification_broadcasts DROP CONSTRAINT notification_broadcasts_audience_check;
ALTER TABLE notification_broadcasts
  ADD CONSTRAINT notification_broadcasts_audience_check CHECK (audience IN ('all', 'card_type', 'member', 'segment')),
  ADD COLUMN audience_segment TEXT CHECK (audience_segment IN ('inactive', 'expiring', 'neverRedeemed', 'topSavers')),
  ADD CONSTRAINT notification_broadcasts_segment_check CHECK ((audience = 'segment') = (audience_segment IS NOT NULL));

-- Searches that found nothing, by time (the "what members look for" report)
CREATE INDEX idx_member_recent_searches_no_results ON member_recent_searches (searched_at DESC, query_key) WHERE result_count = 0;

-- What members opened, by time (active members per day on the Overview)
CREATE INDEX idx_member_usage_time ON member_usage_events (occurred_at, member_id);
