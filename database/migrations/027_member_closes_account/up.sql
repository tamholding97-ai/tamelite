-- A member can delete (close) their account in the app. Nothing is removed: the member becomes
-- "deactivated" (their email and number are free again), every sign-in ends and their devices stop
-- getting notifications. These columns say it was the member's own choice, and why.
ALTER TABLE members
  ADD COLUMN closed_by_member_at TIMESTAMPTZ,
  ADD COLUMN close_reason        TEXT CHECK (char_length(close_reason) <= 500);

ALTER TABLE member_sessions DROP CONSTRAINT member_sessions_revoked_reason_check;
ALTER TABLE member_sessions ADD CONSTRAINT member_sessions_revoked_reason_check
  CHECK (revoked_reason IN ('rotated', 'logout', 'password_changed', 'reuse_detected', 'account_blocked', 'account_closed'));

ALTER TABLE member_devices DROP CONSTRAINT member_devices_inactive_reason_check;
ALTER TABLE member_devices ADD CONSTRAINT member_devices_inactive_reason_check
  CHECK (inactive_reason IN ('logout', 'signed_out', 'token_moved', 'token_invalid', 'account_closed'));
