-- Only for development
DELETE FROM role_permissions WHERE permission_key = 'locations.manage';
DELETE FROM permissions WHERE key = 'locations.manage';
ALTER TABLE attachments DROP CONSTRAINT attachments_owner_type_check;
ALTER TABLE attachments ADD CONSTRAINT attachments_owner_type_check
  CHECK (owner_type IN ('category', 'offer', 'partner', 'branch', 'member', 'card_type', 'promotion'));
ALTER TABLE partner_branches DROP COLUMN IF EXISTS location_id;
DROP TABLE IF EXISTS popular_locations;
