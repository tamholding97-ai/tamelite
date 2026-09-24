DROP FUNCTION IF EXISTS next_card_number();
DROP SEQUENCE IF EXISTS member_card_number_seq;
DROP TABLE IF EXISTS membership_notifications;
DROP TABLE IF EXISTS membership_periods;
ALTER TABLE card_requests DROP COLUMN IF EXISTS membership_period;

UPDATE members SET status = 'suspended' WHERE status = 'expired';
ALTER TABLE members DROP CONSTRAINT members_status_check;
ALTER TABLE members ADD CONSTRAINT members_status_check
  CHECK (status IN ('waiting', 'active', 'suspended', 'deactivated'));

DROP INDEX IF EXISTS idx_members_membership_end;
ALTER TABLE members
  DROP CONSTRAINT IF EXISTS members_membership_dates,
  DROP COLUMN IF EXISTS card_number,
  DROP COLUMN IF EXISTS membership_end,
  DROP COLUMN IF EXISTS membership_start,
  DROP COLUMN IF EXISTS membership_period;
