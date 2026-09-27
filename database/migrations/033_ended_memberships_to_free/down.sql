-- Members moved to Free stay there (nothing is undone); only the history source is narrowed again.
ALTER TABLE membership_periods DROP CONSTRAINT membership_periods_source_check;
ALTER TABLE membership_periods ADD CONSTRAINT membership_periods_source_check
  CHECK (source IN ('approval', 'renewal', 'app_signup', 'period_change', 'ended_to_free')) NOT VALID;
