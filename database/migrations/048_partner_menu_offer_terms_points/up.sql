-- 1. A partner's menu: one optional file (a PDF or a picture) in attachments, purpose 'menu'. Uploading
--    another marks the old one removed (kept), like a logo or cover.
ALTER TABLE attachments DROP CONSTRAINT attachments_purpose_check;
ALTER TABLE attachments ADD CONSTRAINT attachments_purpose_check CHECK (purpose IN ('cover', 'gallery', 'logo', 'menu'));
DROP INDEX uq_attachments_single;
CREATE UNIQUE INDEX uq_attachments_single ON attachments (owner_type, owner_id, purpose)
  WHERE status = 'active' AND purpose IN ('cover', 'logo', 'menu');

-- 2. An offer's terms become a list of points (up to 20; the API keeps each to 300 characters). Existing terms
--    are kept: each line becomes a point (bullets at the start of a line are dropped).
ALTER TABLE offers DROP CONSTRAINT offers_terms_en_check, DROP CONSTRAINT offers_terms_ar_check;
ALTER TABLE offers ALTER COLUMN terms_en DROP DEFAULT, ALTER COLUMN terms_ar DROP DEFAULT;
CREATE FUNCTION pg_temp.to_points(t TEXT) RETURNS TEXT[] LANGUAGE sql IMMUTABLE AS $$
  SELECT COALESCE(array_agg(p ORDER BY n), '{}')
  FROM (SELECT n, btrim(regexp_replace(line, '^\s*([-*•·]|\d+[.)])\s*', '')) AS p
        FROM regexp_split_to_table(t, '\r?\n') WITH ORDINALITY AS l(line, n)) x
  WHERE p <> ''
$$;
ALTER TABLE offers
  ALTER COLUMN terms_en TYPE TEXT[] USING pg_temp.to_points(terms_en),
  ALTER COLUMN terms_ar TYPE TEXT[] USING pg_temp.to_points(terms_ar);
ALTER TABLE offers
  ALTER COLUMN terms_en SET DEFAULT '{}',
  ALTER COLUMN terms_ar SET DEFAULT '{}',
  ADD CONSTRAINT offers_terms_en_check CHECK (cardinality(terms_en) <= 20),
  ADD CONSTRAINT offers_terms_ar_check CHECK (cardinality(terms_ar) <= 20);
