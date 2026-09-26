-- Mobile app: sign up with an email OR a mobile number, confirmed with a one-time code (OTP), and
-- sign in with a password or a code. Nothing here is ever deleted.

-- 1. A member needs at least one way to be reached, not necessarily an email
ALTER TABLE members ALTER COLUMN email DROP NOT NULL;
ALTER TABLE members
  ADD CONSTRAINT members_email_or_phone CHECK (COALESCE(email, '') <> '' OR COALESCE(phone, '') <> '');

-- When a code sent to the email / number was entered (proves the member owns it)
ALTER TABLE members
  ADD COLUMN email_verified_at TIMESTAMPTZ,
  ADD COLUMN phone_verified_at TIMESTAMPTZ;

-- Google already verified the email of Google-linked members
UPDATE members SET email_verified_at = COALESCE(last_login_at, created_at)
WHERE google_sub IS NOT NULL AND email IS NOT NULL;

-- 2. One row per code sent. Only an HMAC of the code is stored. A new code for the same purpose and
--    address supersedes the old one; at most 5 wrong tries per code.
--    purpose: register (payload holds the pending sign-up: name + password hash), login, reset_password
CREATE TABLE member_otps (
  id             UUID PRIMARY KEY,
  purpose        TEXT NOT NULL CHECK (purpose IN ('register', 'login', 'reset_password')),
  channel        TEXT NOT NULL CHECK (channel IN ('email', 'sms')),
  destination    TEXT NOT NULL,                 -- lower-case email, or phone as "+digits"
  member_id      UUID REFERENCES members(id),   -- null for sign-ups (no member yet)
  payload        JSONB NOT NULL DEFAULT '{}',
  code_hash      TEXT NOT NULL,
  attempts       INT NOT NULL DEFAULT 0,
  requested_ip   TEXT,
  expires_at     TIMESTAMPTZ NOT NULL,
  verified_at    TIMESTAMPTZ,
  superseded_at  TIMESTAMPTZ,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_member_otps_destination ON member_otps (purpose, destination, created_at DESC);
CREATE INDEX idx_member_otps_member ON member_otps (member_id) WHERE member_id IS NOT NULL;

-- 3. Sign-in history: code sign-ins, and the phone number tried
ALTER TABLE member_sign_ins DROP CONSTRAINT member_sign_ins_method_check;
ALTER TABLE member_sign_ins
  ADD CONSTRAINT member_sign_ins_method_check CHECK (method IN ('password', 'google', 'register', 'otp')),
  ADD COLUMN phone_attempted TEXT;
