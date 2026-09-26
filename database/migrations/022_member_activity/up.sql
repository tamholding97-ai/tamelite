-- Member activity for the dashboard's Members list:
--   last_active_at   : the last signed-in request from the app (or sign-in)
--   app_time_seconds : total time with the app open, from the usage sessions the app reports

ALTER TABLE members
  ADD COLUMN last_active_at   TIMESTAMPTZ,
  ADD COLUMN app_time_seconds BIGINT NOT NULL DEFAULT 0 CHECK (app_time_seconds >= 0);

-- Best guess for existing members: their last sign-in or the last time a device was seen
UPDATE members m
SET last_active_at = GREATEST(m.last_login_at, (SELECT max(d.last_seen_at) FROM member_devices d WHERE d.member_id = m.id))
WHERE m.last_login_at IS NOT NULL OR EXISTS (SELECT 1 FROM member_devices d WHERE d.member_id = m.id);

CREATE INDEX idx_members_last_active ON members (last_active_at DESC NULLS LAST);
CREATE INDEX idx_members_app_time ON members (app_time_seconds DESC);

-- One row per app session (app opened -> sent to background). The app reports the running
-- duration while open and once more when it goes to the background; reports only ever raise it.
CREATE TABLE member_app_sessions (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id         UUID NOT NULL REFERENCES members(id),
  client_session_id TEXT NOT NULL CHECK (char_length(client_session_id) BETWEEN 8 AND 100),
  device_id         TEXT,
  platform          TEXT CHECK (platform IN ('android', 'ios')),
  app_version       TEXT,
  started_at        TIMESTAMPTZ NOT NULL,
  duration_seconds  INTEGER NOT NULL CHECK (duration_seconds BETWEEN 0 AND 86400),
  last_reported_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (member_id, client_session_id)
);

CREATE INDEX idx_member_app_sessions_member ON member_app_sessions (member_id, started_at DESC);
