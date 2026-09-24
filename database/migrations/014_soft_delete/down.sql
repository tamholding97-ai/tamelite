-- Before 014, email and mobile number were unique across all members. Once a deleted member's
-- email or number has been registered again, that can't be restored, so stop with a clear reason.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM members d JOIN members m ON m.id <> d.id
    WHERE d.status = 'deleted'
      AND (lower(m.email) = lower(d.email)
           OR (d.phone <> '' AND regexp_replace(m.phone, '[^0-9+]', '', 'g') = regexp_replace(d.phone, '[^0-9+]', '', 'g')))
  ) THEN
    RAISE EXCEPTION 'Can''t roll back 014_soft_delete: a deleted member''s email or mobile number now belongs to another member';
  END IF;
END $$;

DELETE FROM permissions WHERE key = 'members.manage';

DROP INDEX members_phone_unique;
CREATE UNIQUE INDEX members_phone_unique
  ON members (regexp_replace(phone, '[^0-9+]', '', 'g')) WHERE phone IS NOT NULL AND phone <> '';
DROP INDEX members_email_unique;
CREATE UNIQUE INDEX members_email_unique ON members (lower(email));

-- Deleted rows go back to the closest earlier status
UPDATE members SET status = 'suspended' WHERE status = 'deleted';
UPDATE card_requests SET status = 'rejected' WHERE status = 'deleted';

ALTER TABLE members DROP COLUMN deleted_by, DROP COLUMN deleted_at;
ALTER TABLE members DROP CONSTRAINT members_status_check;
ALTER TABLE members ADD CONSTRAINT members_status_check CHECK (status IN ('waiting', 'active', 'suspended'));

ALTER TABLE card_requests DROP COLUMN deleted_by, DROP COLUMN deleted_at;
ALTER TABLE card_requests DROP CONSTRAINT card_requests_status_check;
ALTER TABLE card_requests ADD CONSTRAINT card_requests_status_check CHECK (status IN ('pending', 'approved', 'rejected'));
