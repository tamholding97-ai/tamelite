-- One-time codes: a code is valid for 1 minute (set by the API). Only its hash is ever stored, and
-- the hash is erased once the code is used or after too many wrong tries, so it can never be used
-- again; the row itself stays (without the code) because the hourly send limits count the rows.
-- New purposes: confirming a new mobile number or email from the profile. `checked_at`: forgot
-- password step 2 checked the code; the new password may then be set for 10 minutes.
ALTER TABLE member_otps DROP CONSTRAINT member_otps_purpose_check;
ALTER TABLE member_otps
  ADD CONSTRAINT member_otps_purpose_check CHECK (purpose IN ('register', 'login', 'reset_password', 'change_phone', 'change_email')),
  ALTER COLUMN code_hash DROP NOT NULL,
  ADD COLUMN checked_at TIMESTAMPTZ;

-- Codes already used or locked out: erase their hashes (and sign-up details) now
UPDATE member_otps SET code_hash = NULL, payload = '{}' WHERE verified_at IS NOT NULL OR attempts >= 5;
