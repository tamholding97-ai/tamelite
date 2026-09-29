DELETE FROM role_permissions WHERE permission_key IN ('partners.manage', 'offers.manage');
DELETE FROM permissions WHERE key IN ('partners.manage', 'offers.manage');
ALTER TABLE categories DROP COLUMN IF EXISTS icon_svg, DROP COLUMN IF EXISTS icon_auto, DROP COLUMN IF EXISTS icon_key;
DROP TABLE IF EXISTS attachments;
DROP TABLE IF EXISTS member_favorite_offers;
DROP TABLE IF EXISTS offers;
ALTER TABLE partners
  DROP COLUMN IF EXISTS updated_by, DROP COLUMN IF EXISTS created_by, DROP COLUMN IF EXISTS phone,
  DROP COLUMN IF EXISTS location_ar, DROP COLUMN IF EXISTS location_en;
