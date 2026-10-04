-- Only for development
ALTER TABLE membership_periods DROP COLUMN IF EXISTS ended_early_at, DROP COLUMN IF EXISTS note;
ALTER TABLE membership_periods DROP CONSTRAINT membership_periods_source_check;
ALTER TABLE membership_periods ADD CONSTRAINT membership_periods_source_check
  CHECK (source IN ('approval', 'renewal', 'app_signup', 'period_change', 'ended_to_free'));
