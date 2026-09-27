-- Two-factor authentication for members (Google / Microsoft Authenticator, TOTP RFC 6238).
-- The secret is stored encrypted (AES-256-GCM, key TWO_FACTOR_ENCRYPTION_KEY); it can't be hashed
-- because the server has to read it to check codes. One pending sign-in challenge per member lives
-- on the member row (only its SHA-256), and works once.
ALTER TABLE members
  ADD COLUMN two_factor_enabled             BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN two_factor_secret              TEXT,          -- encrypted; written by setup, live once enabled
  ADD COLUMN two_factor_last_step           BIGINT,        -- last accepted 30-second step (no code twice)
  ADD COLUMN two_factor_failed_attempts     INT NOT NULL DEFAULT 0,
  ADD COLUMN two_factor_failed_since        TIMESTAMPTZ,   -- start of the 15-minute window of wrong codes
  ADD COLUMN two_factor_locked_until        TIMESTAMPTZ,   -- after 5 wrong codes in 15 minutes
  ADD COLUMN two_factor_challenge_hash      TEXT,          -- SHA-256 of the pending sign-in challenge token
  ADD COLUMN two_factor_challenge_expires_at TIMESTAMPTZ,
  ADD COLUMN two_factor_challenge_context   JSONB,         -- how they signed in (method, device name)
  ADD COLUMN two_factor_changed_at          TIMESTAMPTZ,   -- last turned on / off
  ADD COLUMN two_factor_changed_by          UUID REFERENCES users(id) ON DELETE SET NULL; -- admin who turned it off, if any

CREATE UNIQUE INDEX members_two_factor_challenge ON members (two_factor_challenge_hash) WHERE two_factor_challenge_hash IS NOT NULL;

-- Backup codes: 10 per enable, shown once, stored as hashes. A used code is marked used (never
-- works again); turning 2FA off or on again revokes the old ones. Rows are kept for the record.
CREATE TABLE member_two_factor_backup_codes (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id   UUID NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
  code_hash   TEXT NOT NULL,
  used_at     TIMESTAMPTZ,
  revoked_at  TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_member_two_factor_backup_codes_member ON member_two_factor_backup_codes (member_id)
  WHERE used_at IS NULL AND revoked_at IS NULL;
