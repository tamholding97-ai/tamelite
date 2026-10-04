-- Only for development (numbers given since stay as they are)
ALTER TABLE members DROP CONSTRAINT IF EXISTS members_card_number_format;
CREATE OR REPLACE FUNCTION next_card_number() RETURNS TEXT
LANGUAGE plpgsql AS $$
DECLARE
  digits TEXT := lpad(nextval('member_card_number_seq')::text, 8, '0');
  total  INT := 0;
  d      INT;
  i      INT;
BEGIN
  FOR i IN 1..length(digits) LOOP
    d := substr(digits, length(digits) - i + 1, 1)::int;
    IF i % 2 = 1 THEN
      d := d * 2;
      IF d > 9 THEN d := d - 9; END IF;
    END IF;
    total := total + d;
  END LOOP;
  RETURN 'TE' || digits || ((10 - total % 10) % 10)::text;
END $$;
