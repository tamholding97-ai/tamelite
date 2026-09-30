ALTER TABLE offers DROP CONSTRAINT offers_terms_en_check, DROP CONSTRAINT offers_terms_ar_check;
ALTER TABLE offers ALTER COLUMN terms_en DROP DEFAULT, ALTER COLUMN terms_ar DROP DEFAULT;
ALTER TABLE offers
  ALTER COLUMN terms_en TYPE TEXT USING array_to_string(terms_en, E'\n'),
  ALTER COLUMN terms_ar TYPE TEXT USING array_to_string(terms_ar, E'\n');
ALTER TABLE offers
  ALTER COLUMN terms_en SET DEFAULT '',
  ALTER COLUMN terms_ar SET DEFAULT '',
  ADD CONSTRAINT offers_terms_en_check CHECK (char_length(terms_en) <= 2000),
  ADD CONSTRAINT offers_terms_ar_check CHECK (char_length(terms_ar) <= 2000);

DROP INDEX uq_attachments_single;
CREATE UNIQUE INDEX uq_attachments_single ON attachments (owner_type, owner_id, purpose)
  WHERE status = 'active' AND purpose IN ('cover', 'logo');
ALTER TABLE attachments DROP CONSTRAINT attachments_purpose_check;
ALTER TABLE attachments ADD CONSTRAINT attachments_purpose_check CHECK (purpose IN ('cover', 'gallery', 'logo', 'menu'));
