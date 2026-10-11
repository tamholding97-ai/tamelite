-- Only for development (fails while overlays are stored: mark them removed first)
CREATE OR REPLACE FUNCTION card_templates_artwork_changed() RETURNS trigger AS $$
BEGIN
  IF NEW.owner_type = 'card_type' AND NEW.purpose IN ('card_front', 'card_back') THEN
    UPDATE card_templates SET version = version + 1
    WHERE card_type_key = (SELECT key FROM card_types WHERE id = NEW.owner_id);
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

DROP INDEX uq_attachments_single;
CREATE UNIQUE INDEX uq_attachments_single ON attachments (owner_type, owner_id, purpose)
  WHERE status = 'active' AND (purpose IN ('cover', 'logo', 'menu', 'photo') OR (owner_type = 'card_type' AND purpose IN ('card_front', 'card_back')));

ALTER TABLE attachments DROP CONSTRAINT attachments_purpose_check;
ALTER TABLE attachments ADD CONSTRAINT attachments_purpose_check
  CHECK (purpose IN ('cover', 'gallery', 'logo', 'menu', 'photo', 'card_front', 'card_back'));
