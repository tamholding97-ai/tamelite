ALTER TABLE partner_branches DROP COLUMN IF EXISTS opening_hours;
COMMENT ON COLUMN partner_branches.phone IS NULL;
ALTER TABLE partner_branches DROP COLUMN IF EXISTS phones;
