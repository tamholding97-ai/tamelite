-- 1. Members: "deleted" becomes "deactivated" (nothing is ever removed). Suspending, reactivating
--    and deactivating record who made the last status change and when.
DROP INDEX members_email_unique;
DROP INDEX members_phone_unique;
ALTER TABLE members DROP CONSTRAINT members_status_check;
UPDATE members SET status = 'deactivated' WHERE status = 'deleted';
ALTER TABLE members ADD CONSTRAINT members_status_check
  CHECK (status IN ('waiting', 'active', 'suspended', 'deactivated'));
ALTER TABLE members RENAME COLUMN deleted_at TO status_changed_at;
ALTER TABLE members RENAME COLUMN deleted_by TO status_changed_by;

-- A deactivated member no longer holds their email / mobile number
CREATE UNIQUE INDEX members_email_unique ON members (lower(email)) WHERE status <> 'deactivated';
CREATE UNIQUE INDEX members_phone_unique
  ON members (regexp_replace(phone, '[^0-9+]', '', 'g'))
  WHERE phone IS NOT NULL AND phone <> '' AND status <> 'deactivated';

-- 2. The same name / email / mobile rules for every way in (dashboard, mobile app, imports):
--    name 2-100 characters, a valid email, a mobile number of 7-15 digits.
ALTER TABLE members
  ADD CONSTRAINT members_name_length CHECK (char_length(btrim(name)) BETWEEN 2 AND 100),
  ADD CONSTRAINT members_email_format CHECK (email ~* '^[^\s@]+@[^\s@]+\.[^\s@]+$'),
  ADD CONSTRAINT members_phone_format CHECK (
    phone IS NULL OR (phone ~ '^\+?[0-9 ()-]+$' AND regexp_replace(phone, '[^0-9+]', '', 'g') ~ '^\+?[0-9]{7,15}$'));

ALTER TABLE card_requests
  ADD CONSTRAINT card_requests_name_length CHECK (char_length(btrim(name)) BETWEEN 2 AND 100),
  ADD CONSTRAINT card_requests_email_format CHECK (email ~* '^[^\s@]+@[^\s@]+\.[^\s@]+$'),
  ADD CONSTRAINT card_requests_phone_format CHECK (
    phone IS NULL OR (phone ~ '^\+?[0-9 ()-]+$' AND regexp_replace(phone, '[^0-9+]', '', 'g') ~ '^\+?[0-9]{7,15}$'));
