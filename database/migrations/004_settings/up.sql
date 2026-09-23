-- Organization-wide settings: exactly one row.
CREATE TABLE settings (
  id                       SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  organization_name        TEXT NOT NULL,
  support_email            TEXT NOT NULL,
  default_locale           TEXT NOT NULL DEFAULT 'en' CHECK (default_locale IN ('en', 'ar')),
  session_timeout_minutes  INT NOT NULL DEFAULT 480 CHECK (session_timeout_minutes BETWEEN 15 AND 1440),
  updated_at               TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by               UUID REFERENCES users(id) ON DELETE SET NULL
);

CREATE TRIGGER settings_set_updated_at BEFORE UPDATE ON settings
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
