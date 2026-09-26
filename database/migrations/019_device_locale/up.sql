-- The app sends X-Locale (en | ar) instead of X-OS-Version. The device's language is kept so push
-- notifications can be sent in it. os_version is no longer written but kept (data is never removed).
ALTER TABLE member_devices
  ADD COLUMN locale TEXT CHECK (locale IN ('en', 'ar'));

COMMENT ON COLUMN member_devices.os_version IS 'No longer written: the app stopped sending X-OS-Version (migration 019). Kept for old rows.';
COMMENT ON COLUMN member_devices.locale IS 'The app''s language (X-Locale), for push notifications';
