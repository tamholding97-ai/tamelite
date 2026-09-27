-- When a paid membership ends, the member goes back to the Free card and stays active (instead of
-- becoming "expired" and losing access). The history records the switch as 'ended_to_free'.
ALTER TABLE membership_periods DROP CONSTRAINT membership_periods_source_check;
ALTER TABLE membership_periods ADD CONSTRAINT membership_periods_source_check
  CHECK (source IN ('approval', 'renewal', 'app_signup', 'period_change', 'ended_to_free'));

-- Members already expired move to the Free card now (only if a Free card type exists)
WITH free AS (
  SELECT key FROM card_types WHERE is_active AND is_free ORDER BY sort_order, created_at LIMIT 1
), moved AS (
  UPDATE members m
  SET plan = free.key, membership_period = 'none', membership_start = CURRENT_DATE, membership_end = NULL,
      status = 'active', status_changed_at = now(), status_changed_by = NULL,
      card_number = COALESCE(m.card_number, next_card_number()), card_activated_at = COALESCE(m.card_activated_at, now())
  FROM free
  WHERE m.status = 'expired'
  RETURNING m.id, free.key AS plan
)
INSERT INTO membership_periods (member_id, period, start_date, end_date, card_type, source)
SELECT id, 'none', CURRENT_DATE, NULL, plan, 'ended_to_free' FROM moved;
