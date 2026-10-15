-- App versions, per platform, set by the super admin in the dashboard (Super Admin -> App versions) when
-- a new version is in the App Store / Play Store. The app reads them from GET /api/v1/app/version:
--   below min_version    -> update required (the API answers APP_UPDATE_REQUIRED until it's updated)
--   below latest_version -> update available (the app may suggest it)
-- Until a platform is saved here once (updated_at NULL), the Mobile API's server settings are used
-- (MIN_APP_VERSION_*, LATEST_APP_VERSION_*, STORE_URL_*).

CREATE TABLE app_versions (
  platform        TEXT PRIMARY KEY CHECK (platform IN ('android', 'ios')),
  min_version     TEXT CHECK (min_version ~ '^\d{1,4}(\.\d{1,4}){0,3}$'),
  latest_version  TEXT CHECK (latest_version ~ '^\d{1,4}(\.\d{1,4}){0,3}$'),
  store_url       TEXT CHECK (store_url ~ '^https://'),
  -- Shown with the update (optional): what's new / why
  message_en      TEXT CHECK (char_length(message_en) <= 300),
  message_ar      TEXT CHECK (char_length(message_ar) <= 300),
  updated_by      UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_at      TIMESTAMPTZ
);
INSERT INTO app_versions (platform) VALUES ('android'), ('ios');

-- Every save, as it was saved (who and when)
CREATE TABLE app_version_changes (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  platform        TEXT NOT NULL CHECK (platform IN ('android', 'ios')),
  min_version     TEXT,
  latest_version  TEXT,
  store_url       TEXT,
  message_en      TEXT,
  message_ar      TEXT,
  changed_by      UUID REFERENCES users(id) ON DELETE SET NULL,
  changed_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_app_version_changes_platform ON app_version_changes (platform, changed_at DESC);
