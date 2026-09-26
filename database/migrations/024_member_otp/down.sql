ALTER TABLE member_sign_ins DROP COLUMN IF EXISTS phone_attempted;
ALTER TABLE member_sign_ins DROP CONSTRAINT IF EXISTS member_sign_ins_method_check;
ALTER TABLE member_sign_ins
  ADD CONSTRAINT member_sign_ins_method_check CHECK (method IN ('password', 'google', 'register')) NOT VALID;
DROP TABLE IF EXISTS member_otps;
ALTER TABLE members DROP COLUMN IF EXISTS phone_verified_at, DROP COLUMN IF EXISTS email_verified_at;
ALTER TABLE members DROP CONSTRAINT IF EXISTS members_email_or_phone;
-- Only possible while every member still has an email
ALTER TABLE members ALTER COLUMN email SET NOT NULL;
