-- Dashboard admins (people who sign in to the dashboard).
-- App members who use the Flutter app live in `members` (005).
CREATE TABLE users (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name           TEXT NOT NULL,
  email          TEXT NOT NULL,
  password_hash  TEXT,                       -- NULL until an invited admin sets a password
  status         TEXT NOT NULL DEFAULT 'invited' CHECK (status IN ('active', 'invited', 'suspended')),
  last_login_at  TIMESTAMPTZ,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX users_email_unique ON users (lower(email));
CREATE INDEX idx_users_status ON users (status);

CREATE TRIGGER users_set_updated_at BEFORE UPDATE ON users
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
