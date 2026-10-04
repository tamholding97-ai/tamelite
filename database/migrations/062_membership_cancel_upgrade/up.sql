-- The member cancels their membership in the app (back to the Free card, at once) or upgrades it
-- (e.g. Premium -> VIP, starting today). The history keeps both with a note (e.g. "Membership
-- cancelled by the member"); the note of the member's current period shows in the dashboard.
ALTER TABLE membership_periods DROP CONSTRAINT membership_periods_source_check;
ALTER TABLE membership_periods ADD CONSTRAINT membership_periods_source_check
  CHECK (source IN ('approval', 'renewal', 'app_signup', 'period_change', 'ended_to_free', 'member_cancel', 'upgrade'));
ALTER TABLE membership_periods
  ADD COLUMN note TEXT CHECK (char_length(note) <= 500),
  -- Set when a period was ended before its end date (cancelled or upgraded)
  ADD COLUMN ended_early_at TIMESTAMPTZ;
