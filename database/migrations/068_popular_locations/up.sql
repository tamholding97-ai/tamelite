-- Popular Locations (super admin): places members look for, such as malls, areas and hotels
-- ("Place Vendome", "The Pearl"). A branch can belong to one (optional). Never deleted: "delete"
-- marks it removed; inactive and removed ones aren't shown in the app.
CREATE TABLE popular_locations (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name_en     TEXT NOT NULL CHECK (length(trim(name_en)) > 0),
  name_ar     TEXT NOT NULL CHECK (length(trim(name_ar)) > 0),
  status      TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'removed')),
  sort_order  INTEGER NOT NULL DEFAULT 0,
  created_by  UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_by  UUID REFERENCES users(id) ON DELETE SET NULL,
  removed_by  UUID REFERENCES users(id) ON DELETE SET NULL,
  removed_at  TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- One name per location among the ones not removed
CREATE UNIQUE INDEX uq_popular_locations_name_en ON popular_locations (lower(trim(name_en))) WHERE status <> 'removed';
CREATE TRIGGER popular_locations_set_updated_at BEFORE UPDATE ON popular_locations FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE partner_branches ADD COLUMN location_id UUID REFERENCES popular_locations(id) ON DELETE RESTRICT;
CREATE INDEX idx_partner_branches_location ON partner_branches (location_id) WHERE location_id IS NOT NULL;

-- Its picture (optional)
ALTER TABLE attachments DROP CONSTRAINT attachments_owner_type_check;
ALTER TABLE attachments ADD CONSTRAINT attachments_owner_type_check
  CHECK (owner_type IN ('category', 'offer', 'partner', 'branch', 'member', 'card_type', 'promotion', 'location'));

INSERT INTO permissions (key, group_key, name_en, name_ar, sort_order) VALUES
  ('locations.manage', 'offers', 'Manage popular locations', 'إدارة المواقع الشائعة', 103)
ON CONFLICT (key) DO NOTHING;
