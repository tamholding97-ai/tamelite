-- Sign-in for the mobile app (Mobile API). Nothing here is ever deleted: sessions are revoked and
-- reset codes are marked used or expired, so there is a full history.

-- Google sign-in links a member to their Google account ("sub" never changes, email can)
ALTER TABLE members
  ADD COLUMN google_sub          TEXT UNIQUE,
  ADD COLUMN last_login_at       TIMESTAMPTZ,
  ADD COLUMN password_changed_at TIMESTAMPTZ;

-- One row per signed-in device. Only a SHA-256 hash of the refresh token is stored. Each refresh
-- replaces the token (rotation); reusing an old one revokes the whole family (likely stolen).
CREATE TABLE member_sessions (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id       UUID NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
  family_id       UUID NOT NULL,              -- all tokens descended from one sign-in
  token_hash      TEXT NOT NULL UNIQUE,
  device_name     TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at      TIMESTAMPTZ NOT NULL,
  last_used_at    TIMESTAMPTZ,
  revoked_at      TIMESTAMPTZ,
  revoked_reason  TEXT CHECK (revoked_reason IN ('rotated', 'logout', 'password_changed', 'reuse_detected', 'account_blocked')),
  replaced_by     UUID REFERENCES member_sessions(id)
);
CREATE INDEX idx_member_sessions_member ON member_sessions (member_id) WHERE revoked_at IS NULL;
CREATE INDEX idx_member_sessions_family ON member_sessions (family_id);

-- Forgot password: a 6-digit code emailed to the member, stored hashed, valid 15 minutes,
-- at most 5 wrong tries.
CREATE TABLE member_password_resets (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id   UUID NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
  code_hash   TEXT NOT NULL,
  expires_at  TIMESTAMPTZ NOT NULL,
  attempts    INT NOT NULL DEFAULT 0,
  used_at     TIMESTAMPTZ,
  superseded_at TIMESTAMPTZ,                  -- a newer code was requested
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_member_password_resets_member ON member_password_resets (member_id, created_at DESC);
