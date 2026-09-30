-- 1. Days are Qatar days: the database's "today" (CURRENT_DATE), used for offer dates and memberships,
--    follows Qatar time (UTC+3) whatever the server's own time zone is. New connections pick it up.
DO $$ BEGIN
  EXECUTE format('ALTER DATABASE %I SET timezone TO %L', current_database(), 'Asia/Qatar');
END $$;

-- 2. Two levels of categories: main categories and their sub-categories. A sub-category can't have
--    sub-categories, and a category that has sub-categories can't go under another one.
CREATE OR REPLACE FUNCTION categories_two_levels() RETURNS trigger AS $$
BEGIN
  IF NEW.parent_id IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM categories WHERE id = NEW.parent_id AND parent_id IS NOT NULL) THEN
      RAISE EXCEPTION 'A sub-category can''t have its own sub-categories' USING ERRCODE = 'check_violation';
    END IF;
    IF EXISTS (SELECT 1 FROM categories WHERE parent_id = NEW.id) THEN
      RAISE EXCEPTION 'A category with sub-categories can''t go under another one' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER categories_two_levels BEFORE INSERT OR UPDATE OF parent_id ON categories
  FOR EACH ROW EXECUTE FUNCTION categories_two_levels();
