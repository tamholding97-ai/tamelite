-- Only for development: fails while partner / branch / offer / search events exist (they are never deleted here)
DROP INDEX IF EXISTS idx_member_usage_offer_time;
DROP INDEX IF EXISTS idx_member_usage_branch_time;
DROP INDEX IF EXISTS idx_member_usage_partner_time;
ALTER TABLE member_usage_events
  DROP CONSTRAINT member_usage_events_opened_check,
  DROP CONSTRAINT member_usage_events_check,
  DROP CONSTRAINT member_usage_events_kind_check;
ALTER TABLE member_usage_events
  ADD CONSTRAINT member_usage_events_kind_check CHECK (kind IN ('category', 'screen')),
  ADD CONSTRAINT member_usage_events_check CHECK ((kind = 'category') = (category_id IS NOT NULL));
ALTER TABLE member_usage_events
  DROP COLUMN search_text,
  DROP COLUMN offer_id,
  DROP COLUMN branch_id,
  DROP COLUMN partner_id;
