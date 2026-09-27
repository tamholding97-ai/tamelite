ALTER TABLE member_devices DROP CONSTRAINT member_devices_inactive_reason_check;
ALTER TABLE member_devices ADD CONSTRAINT member_devices_inactive_reason_check
  CHECK (inactive_reason IN ('logout', 'signed_out', 'token_moved', 'token_invalid')) NOT VALID;
ALTER TABLE member_sessions DROP CONSTRAINT member_sessions_revoked_reason_check;
ALTER TABLE member_sessions ADD CONSTRAINT member_sessions_revoked_reason_check
  CHECK (revoked_reason IN ('rotated', 'logout', 'password_changed', 'reuse_detected', 'account_blocked')) NOT VALID;
ALTER TABLE members DROP COLUMN IF EXISTS close_reason, DROP COLUMN IF EXISTS closed_by_member_at;
