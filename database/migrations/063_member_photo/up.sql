-- Members add their own photo in the app (printed on their physical card, shown to partner staff when
-- they scan it). Kept with the other pictures (attachments); a new photo replaces the old one, which
-- is kept, marked removed.
ALTER TABLE attachments DROP CONSTRAINT attachments_owner_type_check;
ALTER TABLE attachments ADD CONSTRAINT attachments_owner_type_check CHECK (owner_type IN ('category', 'offer', 'partner', 'branch', 'member'));
ALTER TABLE attachments DROP CONSTRAINT attachments_purpose_check;
ALTER TABLE attachments ADD CONSTRAINT attachments_purpose_check CHECK (purpose IN ('cover', 'gallery', 'logo', 'menu', 'photo'));
DROP INDEX uq_attachments_single;
CREATE UNIQUE INDEX uq_attachments_single ON attachments (owner_type, owner_id, purpose)
  WHERE status = 'active' AND purpose IN ('cover', 'logo', 'menu', 'photo');
