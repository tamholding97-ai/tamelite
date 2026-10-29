-- Sign in with Apple (required by Apple next to Google sign-in). apple_sub is Apple's permanent id for
-- the member; like google_sub, a deleted account no longer holds it. apple_refresh_token (encrypted)
-- is what Apple gave for the member's one-time code: it is revoked at Apple when the account is
-- deleted (an Apple rule), and cleared once that succeeds.
ALTER TABLE members
  ADD COLUMN apple_sub                 TEXT,
  ADD COLUMN apple_refresh_token       TEXT,
  ADD COLUMN apple_revoke_attempts     INT NOT NULL DEFAULT 0,
  ADD COLUMN apple_revoke_last_error   TEXT;

CREATE UNIQUE INDEX members_apple_sub_unique ON members (apple_sub)
  WHERE apple_sub IS NOT NULL AND status <> 'deleted';

-- Deleted accounts whose Apple token still has to be revoked (retried every hour)
CREATE INDEX members_apple_revoke_pending ON members (id)
  WHERE status = 'deleted' AND apple_refresh_token IS NOT NULL;

ALTER TABLE member_sign_ins DROP CONSTRAINT member_sign_ins_method_check;
ALTER TABLE member_sign_ins
  ADD CONSTRAINT member_sign_ins_method_check CHECK (method IN ('password', 'google', 'register', 'otp', 'apple'));
