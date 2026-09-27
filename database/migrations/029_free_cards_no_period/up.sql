-- Free cards have no period: no end date, they never expire, and they aren't called "lifetime".
-- Stored as the period 'none'. Paid cards keep 1 month / 3 months / 1 year / lifetime.

ALTER TABLE members DROP CONSTRAINT members_membership_period_check;
ALTER TABLE members ADD CONSTRAINT members_membership_period_check CHECK (membership_period IN ('1_month', '3_months', '1_year', 'lifetime', 'none'));
ALTER TABLE members DROP CONSTRAINT members_membership_dates;
ALTER TABLE members ADD CONSTRAINT members_membership_dates CHECK (
  membership_period IS NULL
  OR (membership_start IS NOT NULL
      AND (membership_period IN ('lifetime', 'none')) = (membership_end IS NULL)
      AND (membership_end IS NULL OR membership_end >= membership_start)));

ALTER TABLE card_requests DROP CONSTRAINT card_requests_membership_period_check;
ALTER TABLE card_requests ADD CONSTRAINT card_requests_membership_period_check CHECK (membership_period IN ('1_month', '3_months', '1_year', 'lifetime', 'none'));

ALTER TABLE membership_periods DROP CONSTRAINT membership_periods_period_check;
ALTER TABLE membership_periods ADD CONSTRAINT membership_periods_period_check CHECK (period IN ('1_month', '3_months', '1_year', 'lifetime', 'none'));
ALTER TABLE membership_periods DROP CONSTRAINT membership_periods_source_check;
ALTER TABLE membership_periods ADD CONSTRAINT membership_periods_source_check
  CHECK (source IN ('approval', 'renewal', 'app_signup', 'period_change'));

-- Current members with a free card and a lifetime membership: "no period" from today. The old
-- lifetime period stays in their history; the change is recorded as a new history row.
WITH changed AS (
  UPDATE members m
  SET membership_period = 'none', membership_start = CURRENT_DATE, membership_end = NULL
  FROM card_types ct
  WHERE ct.key = m.plan AND ct.price = 0 AND m.membership_period = 'lifetime'
  RETURNING m.id, m.plan
)
INSERT INTO membership_periods (member_id, period, start_date, end_date, card_type, source)
SELECT id, 'none', CURRENT_DATE, NULL, plan, 'period_change' FROM changed;

-- Card requests for free cards (not yet reviewed, or kept for the record) say "no period" too
UPDATE card_requests cr SET membership_period = 'none'
FROM card_types ct
WHERE ct.key = cr.card_type AND ct.price = 0 AND cr.membership_period = 'lifetime';
