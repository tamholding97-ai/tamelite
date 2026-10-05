-- Only for development
DROP TABLE IF EXISTS member_card_designs;
DROP INDEX uq_attachments_single;
CREATE UNIQUE INDEX uq_attachments_single ON attachments (owner_type, owner_id, purpose)
  WHERE status = 'active' AND purpose IN ('cover', 'logo', 'menu', 'photo');
ALTER TABLE attachments DROP CONSTRAINT attachments_storage_check;
ALTER TABLE attachments ADD CONSTRAINT attachments_storage_check CHECK (storage IN ('local', 's3'));
ALTER TABLE attachments DROP CONSTRAINT attachments_purpose_check;
ALTER TABLE attachments ADD CONSTRAINT attachments_purpose_check CHECK (purpose IN ('cover', 'gallery', 'logo', 'menu', 'photo'));
ALTER TABLE attachments DROP CONSTRAINT attachments_owner_type_check;
ALTER TABLE attachments ADD CONSTRAINT attachments_owner_type_check CHECK (owner_type IN ('category', 'offer', 'partner', 'branch', 'member'));
