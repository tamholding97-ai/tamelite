-- Partner branches: one partner (e.g. Sushiminto) can have several places, each with its exact
-- map pin (latitude / longitude). Offers are valid at all of the partner's branches (default) or
-- only at the ones chosen. Nothing is deleted: a closed branch becomes inactive.
CREATE TABLE partner_branches (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id  UUID NOT NULL REFERENCES partners(id) ON DELETE RESTRICT,
  name_en     TEXT NOT NULL CHECK (char_length(btrim(name_en)) BETWEEN 1 AND 120),
  name_ar     TEXT NOT NULL CHECK (char_length(btrim(name_ar)) BETWEEN 1 AND 120),
  address_en  TEXT NOT NULL DEFAULT '' CHECK (char_length(address_en) <= 300),
  address_ar  TEXT NOT NULL DEFAULT '' CHECK (char_length(address_ar) <= 300),
  -- The pin (WGS 84, as on Google Maps). Both or neither: branches carried over from the old
  -- location text have none until a pin is set.
  latitude    NUMERIC(9, 6) CHECK (latitude BETWEEN -90 AND 90),
  longitude   NUMERIC(9, 6) CHECK (longitude BETWEEN -180 AND 180),
  phone       TEXT CHECK (phone IS NULL OR char_length(phone) <= 20),
  status      TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  sort_order  INT NOT NULL DEFAULT 0,
  created_by  UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_by  UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((latitude IS NULL) = (longitude IS NULL))
);
CREATE INDEX idx_partner_branches_partner ON partner_branches (partner_id, status, sort_order);
CREATE TRIGGER partner_branches_set_updated_at BEFORE UPDATE ON partner_branches FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- The location typed on partners so far becomes their first branch (no pin yet)
INSERT INTO partner_branches (partner_id, name_en, name_ar, sort_order)
SELECT id, location_en, COALESCE(NULLIF(location_ar, ''), location_en), 10
FROM partners WHERE btrim(location_en) <> '';

-- Offers: every branch of the partner (default), or only the ones listed in offer_branches
ALTER TABLE offers ADD COLUMN all_branches BOOLEAN NOT NULL DEFAULT true;
CREATE TABLE offer_branches (
  offer_id   UUID NOT NULL REFERENCES offers(id) ON DELETE CASCADE,
  branch_id  UUID NOT NULL REFERENCES partner_branches(id) ON DELETE RESTRICT,
  PRIMARY KEY (offer_id, branch_id)
);
CREATE INDEX idx_offer_branches_branch ON offer_branches (branch_id);
