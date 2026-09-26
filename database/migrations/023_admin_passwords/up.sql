-- Dashboard admins: change password and forgot password.

-- Access tokens issued before this moment stop working (sign-out everywhere after a password
-- change or reset; the session that changed it gets a new token).
ALTER TABLE users ADD COLUMN password_changed_at TIMESTAMPTZ;

-- One row per "forgot password" email. Only a SHA-256 hash of the link's token is stored.
-- Rows are never deleted: used_at when the link was used, invalidated_at when a newer link or a
-- password change replaced it.
CREATE TABLE admin_password_resets (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID NOT NULL REFERENCES users(id),
  token_hash      TEXT NOT NULL UNIQUE,
  requested_ip    TEXT,
  expires_at      TIMESTAMPTZ NOT NULL,
  used_at         TIMESTAMPTZ,
  invalidated_at  TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_admin_password_resets_user ON admin_password_resets (user_id, created_at DESC);
