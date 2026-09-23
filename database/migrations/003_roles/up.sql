-- User -> Role -> Permissions (root README §11)
CREATE TABLE roles (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  key             TEXT NOT NULL UNIQUE,     -- stable identifier, e.g. super_admin
  name_en         TEXT NOT NULL,
  name_ar         TEXT NOT NULL,
  description_en  TEXT NOT NULL DEFAULT '',
  description_ar  TEXT NOT NULL DEFAULT '',
  sort_order      INT NOT NULL DEFAULT 0,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TRIGGER roles_set_updated_at BEFORE UPDATE ON roles
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE permissions (
  key         TEXT PRIMARY KEY,             -- e.g. users.view
  group_key   TEXT NOT NULL,                -- e.g. users
  name_en     TEXT NOT NULL,
  name_ar     TEXT NOT NULL,
  sort_order  INT NOT NULL DEFAULT 0
);

CREATE TABLE role_permissions (
  role_id         UUID NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  permission_key  TEXT NOT NULL REFERENCES permissions(key) ON DELETE CASCADE ON UPDATE CASCADE,
  PRIMARY KEY (role_id, permission_key)
);

CREATE INDEX idx_role_permissions_permission ON role_permissions (permission_key);

ALTER TABLE users ADD COLUMN role_id UUID REFERENCES roles(id) ON DELETE RESTRICT;
CREATE INDEX idx_users_role_id ON users (role_id);
