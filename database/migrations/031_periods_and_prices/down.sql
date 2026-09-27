ALTER TABLE card_types ADD COLUMN price_yearly NUMERIC(10, 2) CHECK (price_yearly >= 0);
UPDATE card_types ct SET price_yearly = round(p.price * (1 - p.discount_percent / 100), 2)
FROM card_type_prices p WHERE p.card_type_key = ct.key AND p.period_key = '1_year' AND p.is_active;
DROP TABLE IF EXISTS card_type_prices;
ALTER TABLE card_types DROP COLUMN IF EXISTS is_free;

ALTER TABLE membership_periods DROP CONSTRAINT membership_periods_period_fkey;
ALTER TABLE membership_periods ADD CONSTRAINT membership_periods_period_check
  CHECK (period IN ('1_month', '3_months', '1_year', 'lifetime', 'none')) NOT VALID;
ALTER TABLE card_requests DROP CONSTRAINT card_requests_membership_period_fkey;
ALTER TABLE card_requests ADD CONSTRAINT card_requests_membership_period_check
  CHECK (membership_period IN ('1_month', '3_months', '1_year', 'lifetime', 'none')) NOT VALID;
ALTER TABLE members DROP CONSTRAINT members_membership_dates;
ALTER TABLE members ADD CONSTRAINT members_membership_dates CHECK (
  membership_period IS NULL
  OR (membership_start IS NOT NULL
      AND (membership_period IN ('lifetime', 'none')) = (membership_end IS NULL)
      AND (membership_end IS NULL OR membership_end >= membership_start))) NOT VALID;
ALTER TABLE members DROP CONSTRAINT members_membership_period_fkey;
ALTER TABLE members ADD CONSTRAINT members_membership_period_check
  CHECK (membership_period IN ('1_month', '3_months', '1_year', 'lifetime', 'none')) NOT VALID;
DROP TABLE IF EXISTS periods;
