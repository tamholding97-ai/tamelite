ALTER TABLE card_requests
  DROP CONSTRAINT card_requests_phone_format,
  DROP CONSTRAINT card_requests_email_format,
  DROP CONSTRAINT card_requests_name_length;
ALTER TABLE members
  DROP CONSTRAINT members_phone_format,
  DROP CONSTRAINT members_email_format,
  DROP CONSTRAINT members_name_length;

DROP INDEX members_phone_unique;
DROP INDEX members_email_unique;
ALTER TABLE members RENAME COLUMN status_changed_by TO deleted_by;
ALTER TABLE members RENAME COLUMN status_changed_at TO deleted_at;
ALTER TABLE members DROP CONSTRAINT members_status_check;
UPDATE members SET status = 'deleted' WHERE status = 'deactivated';
-- 014 only recorded deletions in these columns
UPDATE members SET deleted_at = NULL, deleted_by = NULL WHERE status <> 'deleted';
ALTER TABLE members ADD CONSTRAINT members_status_check
  CHECK (status IN ('waiting', 'active', 'suspended', 'deleted'));
CREATE UNIQUE INDEX members_email_unique ON members (lower(email)) WHERE status <> 'deleted';
CREATE UNIQUE INDEX members_phone_unique
  ON members (regexp_replace(phone, '[^0-9+]', '', 'g'))
  WHERE phone IS NOT NULL AND phone <> '' AND status <> 'deleted';
