-- Membership periods become data the super admin manages (Administration -> Periods), and each
-- card type has its own price per period: an actual price and a discount %, the discounted price
-- being worked out from them. Nothing is ever deleted: periods and prices are deactivated.

-- 1. Periods ----------------------------------------------------------------------------------
CREATE TABLE periods (
  key         TEXT PRIMARY KEY CHECK (key ~ '^[a-z0-9][a-z0-9_-]{0,39}$'),
  name_en     TEXT NOT NULL CHECK (char_length(btrim(name_en)) BETWEEN 1 AND 40),
  name_ar     TEXT NOT NULL CHECK (char_length(btrim(name_ar)) BETWEEN 1 AND 40),
  months      INT CHECK (months BETWEEN 1 AND 120),     -- NULL = never ends
  sort_order  INT NOT NULL DEFAULT 0,
  is_active   BOOLEAN NOT NULL DEFAULT true,            -- offered for new cards and renewals
  is_system   BOOLEAN NOT NULL DEFAULT false,           -- "none" (free cards): not listed, not editable
  updated_by  UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TRIGGER periods_set_updated_at BEFORE UPDATE ON periods FOR EACH ROW EXECUTE FUNCTION set_updated_at();

INSERT INTO periods (key, name_en, name_ar, months, sort_order, is_active, is_system) VALUES
  ('1_month',  '1 month',   'شهر واحد',   1,    10, true,  false),
  ('3_months', '3 months',  '3 أشهر',     3,    20, true,  false),
  ('6_months', '6 months',  '6 أشهر',     6,    30, true,  false),
  ('1_year',   '1 year',    'سنة واحدة',  12,   40, true,  false),
  -- No longer offered; kept for members who already have it (can be activated again)
  ('lifetime', 'Lifetime',  'مدى الحياة', NULL, 50, false, false),
  -- Free cards: no period, never expire
  ('none',     'No period', 'بدون مدة',   NULL, 0,  true,  true);

-- The fixed lists become links to the periods table
ALTER TABLE members DROP CONSTRAINT members_membership_period_check;
ALTER TABLE members ADD CONSTRAINT members_membership_period_fkey
  FOREIGN KEY (membership_period) REFERENCES periods(key) ON UPDATE CASCADE ON DELETE RESTRICT;
-- A period without a length never ends; one with a length always has an end date
ALTER TABLE members DROP CONSTRAINT members_membership_dates;
ALTER TABLE members ADD CONSTRAINT members_membership_dates CHECK (
  membership_period IS NULL
  OR (membership_start IS NOT NULL AND (membership_end IS NULL OR membership_end >= membership_start)));

ALTER TABLE card_requests DROP CONSTRAINT card_requests_membership_period_check;
ALTER TABLE card_requests ADD CONSTRAINT card_requests_membership_period_fkey
  FOREIGN KEY (membership_period) REFERENCES periods(key) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE membership_periods DROP CONSTRAINT membership_periods_period_check;
ALTER TABLE membership_periods ADD CONSTRAINT membership_periods_period_fkey
  FOREIGN KEY (period) REFERENCES periods(key) ON UPDATE CASCADE ON DELETE RESTRICT;

-- 2. Free or paid, and a price per period ---------------------------------------------------------
ALTER TABLE card_types ADD COLUMN is_free BOOLEAN NOT NULL DEFAULT false;
UPDATE card_types SET is_free = (price = 0);

CREATE TABLE card_type_prices (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  card_type_key     TEXT NOT NULL REFERENCES card_types(key) ON UPDATE CASCADE ON DELETE RESTRICT,
  period_key        TEXT NOT NULL REFERENCES periods(key) ON UPDATE CASCADE ON DELETE RESTRICT,
  price             NUMERIC(10, 2) NOT NULL CHECK (price >= 0),                                  -- actual price, QAR
  discount_percent  NUMERIC(5, 2) NOT NULL DEFAULT 0 CHECK (discount_percent >= 0 AND discount_percent <= 100),
  is_active         BOOLEAN NOT NULL DEFAULT true,                                               -- offered
  updated_by        UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (card_type_key, period_key)
);
CREATE TRIGGER card_type_prices_set_updated_at BEFORE UPDATE ON card_type_prices FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Starting prices from today's monthly price: 1, 3, 6 and 12 months, no discount; where a yearly
-- price was set, the 1-year price keeps it (as 12 months with the matching discount)
INSERT INTO card_type_prices (card_type_key, period_key, price, discount_percent)
SELECT ct.key, p.key, round(ct.price * p.months, 2),
       CASE WHEN p.key = '1_year' AND ct.price_yearly IS NOT NULL AND ct.price > 0
            THEN LEAST(100, GREATEST(0, round((1 - ct.price_yearly / (ct.price * 12)) * 100, 2)))
            ELSE 0 END
FROM card_types ct
CROSS JOIN periods p
WHERE NOT ct.is_free AND p.key IN ('1_month', '3_months', '6_months', '1_year');

-- The yearly price now lives in card_type_prices
ALTER TABLE card_types DROP COLUMN price_yearly;
