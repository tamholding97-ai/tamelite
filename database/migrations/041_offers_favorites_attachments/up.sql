-- Partners (the shop / restaurant / venue behind an offer), offers, members' liked offers (My List),
-- attachments (pictures of categories, offers and partners) and automatic icons for categories.
-- Nothing is deleted: partners and offers become inactive, a removed like or picture is marked.

-- Partners: where they are
ALTER TABLE partners
  ADD COLUMN location_en TEXT NOT NULL DEFAULT '' CHECK (char_length(location_en) <= 160),
  ADD COLUMN location_ar TEXT NOT NULL DEFAULT '' CHECK (char_length(location_ar) <= 160),
  ADD COLUMN phone       TEXT CHECK (phone IS NULL OR char_length(phone) <= 20),
  ADD COLUMN created_by  UUID REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN updated_by  UUID REFERENCES users(id) ON DELETE SET NULL;

-- Offers: one partner, one category (the app lists it under that category and every category above it).
-- Prices are optional (e.g. "20% off the bill"); when given, the offer price is at most the original.
CREATE TABLE offers (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id      UUID NOT NULL REFERENCES partners(id) ON DELETE RESTRICT,
  category_id     UUID NOT NULL REFERENCES categories(id) ON DELETE RESTRICT,
  title_en        TEXT NOT NULL CHECK (char_length(btrim(title_en)) BETWEEN 1 AND 120),
  title_ar        TEXT NOT NULL CHECK (char_length(btrim(title_ar)) BETWEEN 1 AND 120),
  description_en  TEXT NOT NULL DEFAULT '' CHECK (char_length(description_en) <= 2000),
  description_ar  TEXT NOT NULL DEFAULT '' CHECK (char_length(description_ar) <= 2000),
  terms_en        TEXT NOT NULL DEFAULT '' CHECK (char_length(terms_en) <= 2000),
  terms_ar        TEXT NOT NULL DEFAULT '' CHECK (char_length(terms_ar) <= 2000),
  original_price  NUMERIC(10, 2) CHECK (original_price IS NULL OR original_price > 0),
  offer_price     NUMERIC(10, 2) CHECK (offer_price IS NULL OR offer_price >= 0),
  currency        TEXT NOT NULL DEFAULT 'QAR' CHECK (currency ~ '^[A-Z]{3}$'),
  valid_from      DATE,
  valid_to        DATE,
  status          TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  sort_order      INT NOT NULL DEFAULT 0,
  created_by      UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_by      UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((original_price IS NULL) = (offer_price IS NULL)),
  CHECK (offer_price IS NULL OR offer_price <= original_price),
  CHECK (valid_from IS NULL OR valid_to IS NULL OR valid_to >= valid_from)
);
CREATE INDEX idx_offers_category ON offers (category_id, status, sort_order);
CREATE INDEX idx_offers_partner ON offers (partner_id, status);
CREATE TRIGGER offers_set_updated_at BEFORE UPDATE ON offers FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- My List: the offers a member liked. Removing sets removed_at; liking again clears it.
CREATE TABLE member_favorite_offers (
  member_id   UUID NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  offer_id    UUID NOT NULL REFERENCES offers(id) ON DELETE RESTRICT,
  liked_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  removed_at  TIMESTAMPTZ,
  PRIMARY KEY (member_id, offer_id)
);
CREATE INDEX idx_member_favorites_list ON member_favorite_offers (member_id, liked_at DESC) WHERE removed_at IS NULL;
CREATE INDEX idx_member_favorites_offer ON member_favorite_offers (offer_id) WHERE removed_at IS NULL;

-- Attachments: every uploaded file. The file itself is in storage (the server's disk now, cloud
-- storage later: `storage`), under `storage_key`; pictures are resized into `variants`
-- ({ "small": { "key", "width", "height" }, "medium": …, "large": … }). A cover or logo has one
-- active file per owner; uploading another marks the old one removed.
CREATE TABLE attachments (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_type     TEXT NOT NULL CHECK (owner_type IN ('category', 'offer', 'partner')),
  owner_id       UUID NOT NULL,
  purpose        TEXT NOT NULL CHECK (purpose IN ('cover', 'gallery', 'logo')),
  original_name  TEXT NOT NULL DEFAULT '' CHECK (char_length(original_name) <= 255),
  mime_type      TEXT NOT NULL,
  size_bytes     INT NOT NULL CHECK (size_bytes > 0),
  width          INT,
  height         INT,
  storage        TEXT NOT NULL DEFAULT 'local' CHECK (storage IN ('local', 's3')),
  storage_key    TEXT NOT NULL,
  variants       JSONB NOT NULL DEFAULT '{}',
  sort_order     INT NOT NULL DEFAULT 0,
  status         TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'removed')),
  created_by     UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  removed_by     UUID REFERENCES users(id) ON DELETE SET NULL,
  removed_at     TIMESTAMPTZ
);
CREATE INDEX idx_attachments_owner ON attachments (owner_type, owner_id, purpose, sort_order) WHERE status = 'active';
CREATE UNIQUE INDEX uq_attachments_single ON attachments (owner_type, owner_id, purpose)
  WHERE status = 'active' AND purpose IN ('cover', 'logo');

-- Category icons: chosen automatically from the name (icon_auto), or picked in the dashboard.
-- icon_svg is the icon itself, so the app can draw it without another request.
ALTER TABLE categories
  ADD COLUMN icon_key  TEXT CHECK (icon_key IS NULL OR icon_key ~ '^[a-z][a-z0-9-]{0,39}$'),
  ADD COLUMN icon_auto BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN icon_svg  TEXT CHECK (icon_svg IS NULL OR char_length(icon_svg) <= 4000);

INSERT INTO permissions (key, group_key, name_en, name_ar, sort_order) VALUES
  ('partners.manage', 'partners', 'Add, edit and deactivate partners', 'إضافة الشركاء وتعديلهم وإلغاء تفعيلهم', 97),
  ('offers.manage', 'offers', 'Add, edit and deactivate offers', 'إضافة العروض وتعديلها وإلغاء تفعيلها', 98)
ON CONFLICT (key) DO NOTHING;
