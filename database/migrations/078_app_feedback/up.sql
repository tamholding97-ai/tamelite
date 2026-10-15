-- One-way feedback from the app (Help & Support -> Send feedback): an issue report, an improvement idea
-- or general feedback. No reply and no conversation (problems that need an answer are support tickets,
-- 077). The app's headers say where it came from. Admins read them in the dashboard (Feedback & Support
-- -> Feedback) and mark them reviewed. Nothing is deleted.

CREATE TABLE app_feedback (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id     UUID NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
  -- issue: report an issue | improvement: suggest an improvement | general: general feedback
  type          TEXT NOT NULL CHECK (type IN ('issue', 'improvement', 'general')),
  message       TEXT NOT NULL CHECK (char_length(trim(message)) BETWEEN 10 AND 1000),
  -- X-Platform, X-App-Version, X-Device-Id, Accept-Language; the phone model from the latest sign-in
  platform      TEXT,
  app_version   TEXT,
  device_id     TEXT,
  locale        TEXT,
  device_model  TEXT,
  reviewed_at   TIMESTAMPTZ,
  reviewed_by   UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_app_feedback_created ON app_feedback (created_at DESC);
CREATE INDEX idx_app_feedback_new ON app_feedback (created_at DESC) WHERE reviewed_at IS NULL;
CREATE INDEX idx_app_feedback_member ON app_feedback (member_id, created_at DESC);
