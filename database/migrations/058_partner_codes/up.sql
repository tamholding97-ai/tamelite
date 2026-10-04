-- Every partner has its own 4-digit code (0000-9999), given automatically when the partner is
-- added (in the dashboard, or by approving an application) and never reused by another partner.
ALTER TABLE partners ADD COLUMN code TEXT CHECK (code ~ '^[0-9]{4}$');

CREATE FUNCTION new_partner_code() RETURNS TEXT LANGUAGE sql VOLATILE AS $$
  SELECT lpad(n::text, 4, '0') FROM generate_series(0, 9999) AS n
  WHERE NOT EXISTS (SELECT 1 FROM partners p WHERE p.code = lpad(n::text, 4, '0'))
  ORDER BY random() LIMIT 1
$$;

-- The partners there already, oldest first
DO $$
DECLARE r RECORD;
BEGIN
  FOR r IN SELECT id FROM partners ORDER BY created_at, id LOOP
    UPDATE partners SET code = new_partner_code() WHERE id = r.id;
  END LOOP;
END $$;
ALTER TABLE partners ALTER COLUMN code SET DEFAULT new_partner_code();
ALTER TABLE partners ALTER COLUMN code SET NOT NULL;
ALTER TABLE partners ADD CONSTRAINT partners_code_key UNIQUE (code);
