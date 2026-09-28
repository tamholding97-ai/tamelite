-- Categories: a tree of any depth (Dining -> Restaurants -> Fine dining -> ...). Each category is
-- open to the card types (plans) of its parent, or to fewer ("restricted" + its own list, always
-- inside the parent's). Top-level categories are open to every card type unless restricted.
-- Nothing is deleted: "delete" makes a category inactive (its children are hidden with it).
CREATE TABLE categories (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  parent_id       UUID REFERENCES categories(id) ON DELETE RESTRICT,
  name_en         TEXT NOT NULL CHECK (char_length(btrim(name_en)) BETWEEN 1 AND 80),
  name_ar         TEXT NOT NULL CHECK (char_length(btrim(name_ar)) BETWEEN 1 AND 80),
  description_en  TEXT NOT NULL DEFAULT '' CHECK (char_length(description_en) <= 500),
  description_ar  TEXT NOT NULL DEFAULT '' CHECK (char_length(description_ar) <= 500),
  icon            TEXT NOT NULL DEFAULT '' CHECK (char_length(icon) <= 16),   -- an emoji
  sort_order      INT NOT NULL DEFAULT 0,
  is_active       BOOLEAN NOT NULL DEFAULT true,
  restricted      BOOLEAN NOT NULL DEFAULT false,   -- false: same plans as the parent (all at the top)
  created_by      UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_by      UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (parent_id IS NULL OR parent_id <> id)
);
CREATE INDEX idx_categories_parent ON categories (parent_id, sort_order);
CREATE TRIGGER categories_set_updated_at BEFORE UPDATE ON categories FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- The plans a restricted category is open to
CREATE TABLE category_card_types (
  category_id    UUID NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  card_type_key  TEXT NOT NULL REFERENCES card_types(key) ON UPDATE CASCADE ON DELETE RESTRICT,
  PRIMARY KEY (category_id, card_type_key)
);

-- What members open in the app: categories and screens. One row per open (repeats within a few
-- seconds are dropped by the API). Times are the server's. Used to put each member's most-used
-- categories first, and for the usage figures in the dashboard.
CREATE TABLE member_usage_events (
  id           BIGSERIAL PRIMARY KEY,
  member_id    UUID NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  kind         TEXT NOT NULL CHECK (kind IN ('category', 'screen')),
  category_id  UUID REFERENCES categories(id) ON DELETE CASCADE,
  screen       TEXT CHECK (screen ~ '^[a-z0-9][a-z0-9_.-]{0,49}$'),
  platform     TEXT,
  app_version  TEXT,
  occurred_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((kind = 'category') = (category_id IS NOT NULL)),
  CHECK ((kind = 'screen') = (screen IS NOT NULL))
);
CREATE INDEX idx_member_usage_member_category ON member_usage_events (member_id, category_id, occurred_at DESC) WHERE kind = 'category';
CREATE INDEX idx_member_usage_category_time ON member_usage_events (category_id, occurred_at DESC) WHERE kind = 'category';
CREATE INDEX idx_member_usage_screen_time ON member_usage_events (screen, occurred_at DESC) WHERE kind = 'screen';

INSERT INTO permissions (key, group_key, name_en, name_ar, sort_order)
VALUES ('categories.manage', 'categories', 'Add, edit and deactivate categories', 'إضافة الفئات وتعديلها وإلغاء تفعيلها', 95)
ON CONFLICT (key) DO NOTHING;
