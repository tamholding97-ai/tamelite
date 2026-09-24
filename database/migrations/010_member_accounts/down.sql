ALTER TABLE card_requests DROP COLUMN IF EXISTS requested_by;
DROP INDEX IF EXISTS idx_members_source;
ALTER TABLE members
  DROP COLUMN IF EXISTS source,
  DROP COLUMN IF EXISTS must_change_password,
  DROP COLUMN IF EXISTS password_hash;
