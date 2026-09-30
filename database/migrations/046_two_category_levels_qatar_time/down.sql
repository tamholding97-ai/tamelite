DROP TRIGGER IF EXISTS categories_two_levels ON categories;
DROP FUNCTION IF EXISTS categories_two_levels();
DO $$ BEGIN
  EXECUTE format('ALTER DATABASE %I RESET timezone', current_database());
END $$;
