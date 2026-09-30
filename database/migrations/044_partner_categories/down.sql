COMMENT ON COLUMN offers.category_id IS NULL;
DROP INDEX IF EXISTS idx_partner_branches_category;
DROP INDEX IF EXISTS idx_partners_category;
ALTER TABLE partner_branches DROP COLUMN IF EXISTS category_id;
ALTER TABLE partners DROP COLUMN IF EXISTS category_id;
