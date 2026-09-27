UPDATE card_requests SET membership_period = 'lifetime' WHERE membership_period = 'none';
UPDATE members SET membership_period = 'lifetime' WHERE membership_period = 'none';
UPDATE membership_periods SET period = 'lifetime' WHERE period = 'none';
ALTER TABLE membership_periods DROP CONSTRAINT membership_periods_source_check;
ALTER TABLE membership_periods ADD CONSTRAINT membership_periods_source_check
  CHECK (source IN ('approval', 'renewal', 'app_signup', 'period_change')) NOT VALID;
ALTER TABLE membership_periods DROP CONSTRAINT membership_periods_period_check;
ALTER TABLE membership_periods ADD CONSTRAINT membership_periods_period_check CHECK (period IN ('1_month', '3_months', '1_year', 'lifetime'));
ALTER TABLE card_requests DROP CONSTRAINT card_requests_membership_period_check;
ALTER TABLE card_requests ADD CONSTRAINT card_requests_membership_period_check CHECK (membership_period IN ('1_month', '3_months', '1_year', 'lifetime'));
ALTER TABLE members DROP CONSTRAINT members_membership_dates;
ALTER TABLE members ADD CONSTRAINT members_membership_dates CHECK (
  membership_period IS NULL
  OR (membership_start IS NOT NULL
      AND (membership_period = 'lifetime') = (membership_end IS NULL)
      AND (membership_end IS NULL OR membership_end >= membership_start)));
ALTER TABLE members DROP CONSTRAINT members_membership_period_check;
ALTER TABLE members ADD CONSTRAINT members_membership_period_check CHECK (membership_period IN ('1_month', '3_months', '1_year', 'lifetime'));
