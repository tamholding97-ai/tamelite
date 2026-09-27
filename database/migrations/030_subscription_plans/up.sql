-- Subscription Plans: the full details of each card type (what the dashboard's plan page and the
-- app's "choose your card" screen show) and the benefits each plan includes.

ALTER TABLE card_types
  ADD COLUMN tagline_en   TEXT NOT NULL DEFAULT '' CHECK (char_length(tagline_en) <= 80),
  ADD COLUMN tagline_ar   TEXT NOT NULL DEFAULT '' CHECK (char_length(tagline_ar) <= 80),
  ADD COLUMN icon         TEXT NOT NULL DEFAULT '' CHECK (char_length(icon) <= 16),      -- an emoji, e.g. ⭐
  ADD COLUMN card_color   TEXT NOT NULL DEFAULT '#11718C' CHECK (card_color ~ '^#[0-9A-Fa-f]{6}$'),
  ADD COLUMN is_popular   BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN price_yearly NUMERIC(10, 2) CHECK (price_yearly >= 0);                     -- QAR per year; NULL = not offered yearly

-- Sensible starting looks for the usual card types
UPDATE card_types SET icon = '🎟️', card_color = '#5B6B7A' WHERE key = 'free' AND icon = '';
UPDATE card_types SET icon = '⭐', card_color = '#11718C', is_popular = true WHERE key = 'premium' AND icon = '';
UPDATE card_types SET icon = '👑', card_color = '#1F2937' WHERE key = 'vip' AND icon = '';

-- Benefits of each plan. Never deleted: a benefit that no longer applies is made inactive.
CREATE TABLE card_type_benefits (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  card_type_key  TEXT NOT NULL REFERENCES card_types(key) ON UPDATE CASCADE ON DELETE RESTRICT,
  icon           TEXT NOT NULL DEFAULT '' CHECK (char_length(icon) <= 16),
  title_en       TEXT NOT NULL CHECK (char_length(btrim(title_en)) BETWEEN 1 AND 80),
  title_ar       TEXT NOT NULL CHECK (char_length(btrim(title_ar)) BETWEEN 1 AND 80),
  detail_en      TEXT NOT NULL DEFAULT '' CHECK (char_length(detail_en) <= 160),
  detail_ar      TEXT NOT NULL DEFAULT '' CHECK (char_length(detail_ar) <= 160),
  sort_order     INT NOT NULL DEFAULT 0,
  is_active      BOOLEAN NOT NULL DEFAULT true,
  updated_by     UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_card_type_benefits_type ON card_type_benefits (card_type_key, sort_order);
CREATE TRIGGER card_type_benefits_set_updated_at BEFORE UPDATE ON card_type_benefits
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
