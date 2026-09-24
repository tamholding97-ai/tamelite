-- Card types become data the super admin manages, instead of a fixed list in CHECK constraints.
CREATE TABLE card_types (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  key             TEXT NOT NULL UNIQUE CHECK (key ~ '^[a-z0-9][a-z0-9_-]{0,39}$'),  -- stable id stored on members / card_requests
  name_en         TEXT NOT NULL,
  name_ar         TEXT NOT NULL,
  description_en  TEXT NOT NULL DEFAULT '',
  description_ar  TEXT NOT NULL DEFAULT '',
  price           NUMERIC(10, 2) NOT NULL DEFAULT 0 CHECK (price >= 0),  -- monthly, QAR; 0 = free
  is_active       BOOLEAN NOT NULL DEFAULT true,                        -- inactive types can't be chosen for new requests
  sort_order      INT NOT NULL DEFAULT 0,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TRIGGER card_types_set_updated_at BEFORE UPDATE ON card_types
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

INSERT INTO card_types (key, name_en, name_ar, price, sort_order) VALUES
  ('free',    'Free',    'مجانية',  0,   10),
  ('premium', 'Premium', 'بريميوم', 99,  20),
  ('vip',     'VIP',     'VIP',     199, 30);

-- Keep existing rows valid if they still use the old "basic" type
INSERT INTO card_types (key, name_en, name_ar, price, sort_order)
SELECT 'basic', 'Basic', 'أساسية', 49, 15
WHERE EXISTS (SELECT 1 FROM members WHERE plan = 'basic')
   OR EXISTS (SELECT 1 FROM card_requests WHERE card_type = 'basic');

ALTER TABLE members DROP CONSTRAINT IF EXISTS members_plan_check;
ALTER TABLE card_requests DROP CONSTRAINT IF EXISTS card_requests_card_type_check;

-- A type in use can't be deleted (deactivate it instead); renaming a key follows through
ALTER TABLE members
  ADD CONSTRAINT members_plan_fkey FOREIGN KEY (plan) REFERENCES card_types(key) ON UPDATE CASCADE ON DELETE RESTRICT;
ALTER TABLE card_requests
  ADD CONSTRAINT card_requests_card_type_fkey FOREIGN KEY (card_type) REFERENCES card_types(key) ON UPDATE CASCADE ON DELETE RESTRICT;

CREATE INDEX idx_members_plan ON members (plan);
