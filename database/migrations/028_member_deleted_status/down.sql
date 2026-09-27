ALTER TABLE membership_periods DROP CONSTRAINT membership_periods_source_check;
ALTER TABLE membership_periods ADD CONSTRAINT membership_periods_source_check
  CHECK (source IN ('approval', 'renewal')) NOT VALID;
DROP INDEX members_email_unique;
DROP INDEX members_phone_unique;
UPDATE members SET status = 'deactivated' WHERE status = 'deleted';
CREATE UNIQUE INDEX members_email_unique ON members (lower(email)) WHERE status <> 'deactivated';
CREATE UNIQUE INDEX members_phone_unique
  ON members (regexp_replace(phone, '[^0-9+]', '', 'g'))
  WHERE phone IS NOT NULL AND phone <> '' AND status <> 'deactivated';
ALTER TABLE members DROP CONSTRAINT members_status_check;
ALTER TABLE members ADD CONSTRAINT members_status_check
  CHECK (status IN ('waiting', 'active', 'suspended', 'expired', 'deactivated'));
