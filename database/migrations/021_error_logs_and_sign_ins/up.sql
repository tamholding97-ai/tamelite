-- 1. Every error the APIs return (and errors the app reports), to find and fix problems quickly.
--    Never stores passwords, tokens or request bodies; `detail` / `stack` are internal only.
CREATE TABLE api_error_logs (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  occurred_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  source        TEXT NOT NULL CHECK (source IN ('mobile_api', 'dashboard_api', 'mobile_app')),
  category      TEXT NOT NULL CHECK (category IN (
                  'validation',        -- bad input from the client
                  'business',          -- a rule said no (wrong password, duplicate email, not allowed…)
                  'not_found',         -- record or endpoint doesn't exist
                  'auth',              -- missing / expired / invalid token, blocked account
                  'rate_limit',        -- too many attempts
                  'outdated_app',      -- app version below the minimum
                  'database',          -- PostgreSQL error (connection, constraint, query)
                  'external_service',  -- email, Firebase, Google…
                  'code_bug',          -- unexpected exception in our code
                  'client_crash',      -- reported by the app: a crash
                  'client_error')),    -- reported by the app: a handled error
  severity      TEXT NOT NULL CHECK (severity IN ('info', 'warning', 'error', 'critical')),
  code          TEXT NOT NULL,         -- the code the client got (or the app's own code)
  message       TEXT,                  -- what the client was told
  detail        TEXT,                  -- internal: exception text, database error code / constraint
  stack         TEXT,                  -- internal: stack trace (code bugs, app crashes)
  http_method   TEXT,
  path          TEXT,
  query         TEXT,                  -- query string without secrets
  status_code   INT,                   -- HTTP status that was returned
  api_version   TEXT,                  -- v1, v2… from the path
  member_id     UUID REFERENCES members(id) ON DELETE SET NULL,
  admin_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  device_id     TEXT,
  platform      TEXT,
  app_version   TEXT,
  os_version    TEXT,
  device_model  TEXT,
  locale        TEXT,
  ip            TEXT,
  user_agent    TEXT,
  context       JSONB NOT NULL DEFAULT '{}'::jsonb  -- extra facts (field that failed, screen in the app…)
);
CREATE INDEX idx_api_error_logs_time ON api_error_logs (occurred_at DESC);
CREATE INDEX idx_api_error_logs_category ON api_error_logs (category, occurred_at DESC);
CREATE INDEX idx_api_error_logs_code ON api_error_logs (code, occurred_at DESC);
CREATE INDEX idx_api_error_logs_app_version ON api_error_logs (platform, app_version) WHERE app_version IS NOT NULL;
CREATE INDEX idx_api_error_logs_member ON api_error_logs (member_id) WHERE member_id IS NOT NULL;

-- 2. Every sign-in to the app (and failed attempts): which device, OS and app version
CREATE TABLE member_sign_ins (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id         UUID REFERENCES members(id) ON DELETE SET NULL,  -- NULL when the email matched no one
  email_attempted   TEXT,
  method            TEXT NOT NULL CHECK (method IN ('password', 'google', 'register')),
  success           BOOLEAN NOT NULL,
  failure_code      TEXT,
  session_family_id UUID,             -- member_sessions.family_id of the sign-in it started
  device_id         TEXT,
  platform          TEXT,
  device_model      TEXT,             -- e.g. "Pixel 8", "iPhone 15 Pro"
  os_version        TEXT,             -- e.g. "15", "17.5"
  app_version       TEXT,
  locale            TEXT,
  ip                TEXT,
  user_agent        TEXT,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_member_sign_ins_member ON member_sign_ins (member_id, created_at DESC);
CREATE INDEX idx_member_sign_ins_time ON member_sign_ins (created_at DESC);
