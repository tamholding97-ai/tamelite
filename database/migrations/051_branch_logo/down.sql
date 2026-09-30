-- Only for development: fails while branch logos exist (they are never deleted here)
ALTER TABLE attachments DROP CONSTRAINT attachments_owner_type_check;
ALTER TABLE attachments ADD CONSTRAINT attachments_owner_type_check CHECK (owner_type IN ('category', 'offer', 'partner'));
