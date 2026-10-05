-- Personalised cards. Each side (front, back) shows either the member's own photo, framed by them
-- (a crop of the original), or the default artwork of their card type (uploaded by the admin).
-- Members' card photos are private: stored outside the public media folder ('private_local') and
-- served only through short-lived signed links. Nothing is deleted: replaced photos are marked removed.
ALTER TABLE attachments DROP CONSTRAINT attachments_owner_type_check;
ALTER TABLE attachments ADD CONSTRAINT attachments_owner_type_check
  CHECK (owner_type IN ('category', 'offer', 'partner', 'branch', 'member', 'card_type'));
ALTER TABLE attachments DROP CONSTRAINT attachments_purpose_check;
ALTER TABLE attachments ADD CONSTRAINT attachments_purpose_check
  CHECK (purpose IN ('cover', 'gallery', 'logo', 'menu', 'photo', 'card_front', 'card_back'));
ALTER TABLE attachments DROP CONSTRAINT attachments_storage_check;
ALTER TABLE attachments ADD CONSTRAINT attachments_storage_check CHECK (storage IN ('local', 's3', 'private_local'));
-- One active picture per owner and purpose, except members' card photos (uploads waiting to be saved)
DROP INDEX uq_attachments_single;
CREATE UNIQUE INDEX uq_attachments_single ON attachments (owner_type, owner_id, purpose)
  WHERE status = 'active' AND (purpose IN ('cover', 'logo', 'menu', 'photo') OR (owner_type = 'card_type' AND purpose IN ('card_front', 'card_back')));

CREATE TABLE member_card_designs (
  member_id      UUID PRIMARY KEY REFERENCES members(id) ON DELETE RESTRICT,
  -- null = the card type's default artwork on that side
  front_photo_id UUID REFERENCES attachments(id) ON DELETE SET NULL,
  -- The visible part of the photo, as fractions of the original: { x, y, w, h } (card shape, 85.6 x 54 mm)
  front_crop     JSONB,
  back_photo_id  UUID REFERENCES attachments(id) ON DELETE SET NULL,
  back_crop      JSONB,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((front_photo_id IS NULL) = (front_crop IS NULL)),
  CHECK ((back_photo_id IS NULL) = (back_crop IS NULL))
);
CREATE TRIGGER member_card_designs_set_updated_at BEFORE UPDATE ON member_card_designs FOR EACH ROW EXECUTE FUNCTION set_updated_at();
