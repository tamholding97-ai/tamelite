-- Only for development
ALTER TABLE partners DROP COLUMN IF EXISTS code;
DROP FUNCTION IF EXISTS new_partner_code();
