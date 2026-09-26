-- The app's devices, for push notifications (FCM). One member can have several devices; one row per
-- (member, device). The member always comes from the access token, never from the request body.
-- Rows are never deleted: a device that signs out, or whose FCM token moves to another member,
-- is marked inactive with a reason.
CREATE TABLE member_devices (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id             UUID NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
  device_id             TEXT NOT NULL CHECK (char_length(device_id) BETWEEN 1 AND 200), -- X-Device-Id: per app install
  platform              TEXT NOT NULL CHECK (platform IN ('android', 'ios')),
  os_version            TEXT,
  app_version           TEXT,
  fcm_token             TEXT,
  fcm_token_updated_at  TIMESTAMPTZ,
  is_active             BOOLEAN NOT NULL DEFAULT true,       -- false: don't send notifications here
  inactive_reason       TEXT CHECK (inactive_reason IN ('logout', 'signed_out', 'token_moved')),
  inactive_at           TIMESTAMPTZ,
  last_seen_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (member_id, device_id)
);

CREATE TRIGGER member_devices_set_updated_at BEFORE UPDATE ON member_devices
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- An FCM token belongs to one app install: only one active device may hold it
CREATE UNIQUE INDEX member_devices_fcm_token_active
  ON member_devices (fcm_token) WHERE is_active AND fcm_token IS NOT NULL;
CREATE INDEX idx_member_devices_member_active ON member_devices (member_id) WHERE is_active;

-- Which device each sign-in came from (X-Device-Id at sign-in)
ALTER TABLE member_sessions ADD COLUMN device_id TEXT;
