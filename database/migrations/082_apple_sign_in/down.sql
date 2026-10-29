DELETE FROM member_sign_ins WHERE method = 'apple';
ALTER TABLE member_sign_ins DROP CONSTRAINT member_sign_ins_method_check;
ALTER TABLE member_sign_ins
  ADD CONSTRAINT member_sign_ins_method_check CHECK (method IN ('password', 'google', 'register', 'otp'));

DROP INDEX IF EXISTS members_apple_revoke_pending;
DROP INDEX IF EXISTS members_apple_sub_unique;
ALTER TABLE members
  DROP COLUMN IF EXISTS apple_revoke_last_error,
  DROP COLUMN IF EXISTS apple_revoke_attempts,
  DROP COLUMN IF EXISTS apple_refresh_token,
  DROP COLUMN IF EXISTS apple_sub;
