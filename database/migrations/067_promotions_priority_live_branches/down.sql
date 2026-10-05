-- Only for development
ALTER TABLE notifications DROP COLUMN IF EXISTS emailed_at;
ALTER TABLE notifications DROP COLUMN IF EXISTS email_status;
DELETE FROM role_permissions WHERE permission_key = 'promotions.manage';
DELETE FROM permissions WHERE key = 'promotions.manage';
ALTER TABLE attachments DROP CONSTRAINT attachments_owner_type_check;
ALTER TABLE attachments ADD CONSTRAINT attachments_owner_type_check
  CHECK (owner_type IN ('category', 'offer', 'partner', 'branch', 'member', 'card_type'));
DROP TABLE IF EXISTS partner_promotions;
DROP FUNCTION IF EXISTS sync_live_status(UUID);
ALTER TABLE partners DROP COLUMN IF EXISTS inactive_reason;
ALTER TABLE partner_branches DROP COLUMN IF EXISTS inactive_reason;
DROP TRIGGER IF EXISTS card_types_default_priority ON card_types;
DROP FUNCTION IF EXISTS card_types_default_priority();
ALTER TABLE card_types DROP COLUMN IF EXISTS priority;
