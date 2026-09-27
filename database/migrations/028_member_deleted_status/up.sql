-- Member statuses:
--   active       can sign in and use the card
--   suspended    blocked for now by a super admin
--   expired      membership ended without renewal (the membership job)
--   deactivated  turned off by a super admin; keeps their email and mobile number
--   deleted      the member deleted their account in the app; email and number are free again
--   waiting      (older sign-ups without a card)
-- Only "active" members can sign in. Nothing is ever removed from the database.

ALTER TABLE members DROP CONSTRAINT members_status_check;
ALTER TABLE members ADD CONSTRAINT members_status_check
  CHECK (status IN ('waiting', 'active', 'suspended', 'expired', 'deactivated', 'deleted'));

-- The old rule ("deactivated frees the email") goes first, so the clean-up below can't trip it
DROP INDEX members_email_unique;
DROP INDEX members_phone_unique;

-- Accounts the member closed in the app become "deleted"
UPDATE members SET status = 'deleted' WHERE status = 'deactivated' AND closed_by_member_at IS NOT NULL;

-- Deactivated members now keep their email / number. Where someone else has taken one since (or
-- two deactivated records share it), the older records become "deleted" so the rule can hold.
WITH ranked AS (
  SELECT id, status, row_number() OVER (PARTITION BY lower(email)
                                        ORDER BY (status <> 'deactivated') DESC, created_at DESC, id) AS n
  FROM members WHERE status <> 'deleted' AND email IS NOT NULL
)
UPDATE members m SET status = 'deleted', status_changed_at = COALESCE(m.status_changed_at, now())
FROM ranked r WHERE m.id = r.id AND r.n > 1 AND r.status = 'deactivated';

WITH ranked AS (
  SELECT id, status, row_number() OVER (PARTITION BY regexp_replace(phone, '[^0-9+]', '', 'g')
                                        ORDER BY (status <> 'deactivated') DESC, created_at DESC, id) AS n
  FROM members WHERE status <> 'deleted' AND phone IS NOT NULL AND phone <> ''
)
UPDATE members m SET status = 'deleted', status_changed_at = COALESCE(m.status_changed_at, now())
FROM ranked r WHERE m.id = r.id AND r.n > 1 AND r.status = 'deactivated';

CREATE UNIQUE INDEX members_email_unique ON members (lower(email)) WHERE status <> 'deleted';
CREATE UNIQUE INDEX members_phone_unique
  ON members (regexp_replace(phone, '[^0-9+]', '', 'g'))
  WHERE phone IS NOT NULL AND phone <> '' AND status <> 'deleted';

-- Memberships started by signing up in the app (no admin approval)
ALTER TABLE membership_periods DROP CONSTRAINT membership_periods_source_check;
ALTER TABLE membership_periods ADD CONSTRAINT membership_periods_source_check
  CHECK (source IN ('approval', 'renewal', 'app_signup'));
