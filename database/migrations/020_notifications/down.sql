UPDATE member_devices SET inactive_reason = 'signed_out' WHERE inactive_reason = 'token_invalid';
ALTER TABLE member_devices DROP CONSTRAINT member_devices_inactive_reason_check;
ALTER TABLE member_devices ADD CONSTRAINT member_devices_inactive_reason_check
  CHECK (inactive_reason IN ('logout', 'signed_out', 'token_moved'));
DROP TABLE IF EXISTS notifications;
DROP TABLE IF EXISTS notification_broadcasts;
