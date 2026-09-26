-- Notifications: an in-app inbox per member, pushed to their devices through Firebase (FCM).
-- Nothing is deleted: read notifications keep read_at; delivery results are recorded.

-- A message an admin sends from the dashboard to many members
CREATE TABLE notification_broadcasts (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title_en            TEXT NOT NULL CHECK (char_length(title_en) BETWEEN 1 AND 100),
  title_ar            TEXT NOT NULL CHECK (char_length(title_ar) BETWEEN 1 AND 100),
  body_en             TEXT NOT NULL CHECK (char_length(body_en) BETWEEN 1 AND 1000),
  body_ar             TEXT NOT NULL CHECK (char_length(body_ar) BETWEEN 1 AND 1000),
  audience            TEXT NOT NULL CHECK (audience IN ('all', 'card_type', 'member')),
  audience_card_type  TEXT REFERENCES card_types(key) ON UPDATE CASCADE ON DELETE RESTRICT,
  audience_member_id  UUID REFERENCES members(id) ON DELETE RESTRICT,
  recipients          INT NOT NULL DEFAULT 0,
  status              TEXT NOT NULL DEFAULT 'sending' CHECK (status IN ('sending', 'done')),
  pushed              INT NOT NULL DEFAULT 0,   -- members reached on at least one device
  push_failed         INT NOT NULL DEFAULT 0,   -- members whose devices all failed
  no_device           INT NOT NULL DEFAULT 0,   -- members with no registered device (inbox only)
  sent_by             UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at         TIMESTAMPTZ,
  CHECK ((audience = 'card_type') = (audience_card_type IS NOT NULL)),
  CHECK ((audience = 'member') = (audience_member_id IS NOT NULL))
);
CREATE INDEX idx_notification_broadcasts_created ON notification_broadcasts (created_at DESC);

-- One row per member per notification: the inbox the app shows
CREATE TABLE notifications (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id     UUID NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
  kind          TEXT NOT NULL CHECK (kind IN ('card_approved', 'membership_renewed', 'renewal_reminder', 'membership_expired', 'admin_message')),
  title_en      TEXT NOT NULL,
  title_ar      TEXT NOT NULL,
  body_en       TEXT NOT NULL,
  body_ar       TEXT NOT NULL,
  data          JSONB NOT NULL DEFAULT '{}'::jsonb,   -- for the app, e.g. {"screen": "membership"}
  broadcast_id  UUID REFERENCES notification_broadcasts(id) ON DELETE RESTRICT,
  dedupe_key    TEXT,                                 -- same key for the same member = created once
  push_status   TEXT NOT NULL DEFAULT 'pending'
                CHECK (push_status IN ('pending', 'sent', 'partial', 'failed', 'no_device', 'not_configured')),
  push_sent     INT NOT NULL DEFAULT 0,               -- devices reached
  push_failed   INT NOT NULL DEFAULT 0,
  read_at       TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (member_id, dedupe_key)
);
CREATE INDEX idx_notifications_member ON notifications (member_id, created_at DESC);
CREATE INDEX idx_notifications_unread ON notifications (member_id) WHERE read_at IS NULL;
CREATE INDEX idx_notifications_broadcast ON notifications (broadcast_id) WHERE broadcast_id IS NOT NULL;

-- Firebase can report a token as dead (app uninstalled): the device is switched off with this reason
ALTER TABLE member_devices DROP CONSTRAINT member_devices_inactive_reason_check;
ALTER TABLE member_devices ADD CONSTRAINT member_devices_inactive_reason_check
  CHECK (inactive_reason IN ('logout', 'signed_out', 'token_moved', 'token_invalid'));
