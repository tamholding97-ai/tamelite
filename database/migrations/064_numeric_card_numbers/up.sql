-- Card numbers: digits only, 12 digits, printed 4-4-4 (e.g. 9010 0000 0017):
--   "90" (TAM Elite) + a 9-digit member number (from 100000001) + a Luhn check digit.
-- Stored without spaces. Members who already have a number get a new one, oldest card first.
CREATE OR REPLACE FUNCTION next_card_number() RETURNS TEXT
LANGUAGE plpgsql AS $$
DECLARE
  digits TEXT := '90' || lpad(nextval('member_card_number_seq')::text, 9, '0');
  total  INT := 0;
  d      INT;
  i      INT;
BEGIN
  -- Luhn: from the right, double every second digit (the check digit will sit to the right)
  FOR i IN 1..length(digits) LOOP
    d := substr(digits, length(digits) - i + 1, 1)::int;
    IF i % 2 = 1 THEN
      d := d * 2;
      IF d > 9 THEN d := d - 9; END IF;
    END IF;
    total := total + d;
  END LOOP;
  RETURN digits || ((10 - total % 10) % 10)::text;
END $$;

-- Member numbers start at 100000001 (the first card isn't "...0001")
SELECT setval('member_card_number_seq', 100000000, true);

DO $$
DECLARE r RECORD;
BEGIN
  FOR r IN SELECT id FROM members WHERE card_number IS NOT NULL ORDER BY COALESCE(card_activated_at, created_at), id LOOP
    UPDATE members SET card_number = next_card_number() WHERE id = r.id;
  END LOOP;
END $$;

ALTER TABLE members ADD CONSTRAINT members_card_number_format CHECK (card_number IS NULL OR card_number ~ '^90[0-9]{10}$');
