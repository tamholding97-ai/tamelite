-- Feedback & Support: members send feedback or an issue from the app (Help & Support -> Contact
-- Support); each becomes a ticket (FB-1001, FB-1002…) that admins answer from the dashboard. Follow-ups
-- stay on the same ticket; a new issue is a new ticket. Admin replies reach the member in the app's
-- inbox, by push and as an email copy (the notification row records each). Internal notes are only for
-- admins. Nothing is deleted.

CREATE SEQUENCE feedback_ticket_number_seq START 1001;

CREATE TABLE feedback_tickets (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  number             INTEGER NOT NULL UNIQUE DEFAULT nextval('feedback_ticket_number_seq'),
  member_id          UUID NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
  category           TEXT NOT NULL CHECK (category IN ('bug', 'payment', 'account', 'card', 'offer', 'partner', 'suggestion', 'complaint', 'other')),
  subject            TEXT NOT NULL CHECK (char_length(trim(subject)) BETWEEN 1 AND 150),
  -- new: not looked at yet | in_progress: being worked on | waiting_member: needs the member's answer |
  -- resolved: answered / fixed (a new message from the member reopens it) | closed: done for good
  status             TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'in_progress', 'waiting_member', 'resolved', 'closed')),
  priority           TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  assigned_to        UUID REFERENCES users(id) ON DELETE SET NULL,
  -- The latest message the member can see, and who sent it ("needs reply": the member's)
  last_message_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_message_from  TEXT NOT NULL DEFAULT 'member' CHECK (last_message_from IN ('member', 'admin')),
  -- When an admin last opened it (unread: the member wrote after this) and when the member last read it
  admin_seen_at      TIMESTAMPTZ,
  member_seen_at     TIMESTAMPTZ,
  -- Where it was sent from
  platform           TEXT,
  app_version        TEXT,
  device_model       TEXT,
  os_version         TEXT,
  resolved_at        TIMESTAMPTZ,
  closed_at          TIMESTAMPTZ,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_feedback_tickets_activity ON feedback_tickets (last_message_at DESC);
CREATE INDEX idx_feedback_tickets_status ON feedback_tickets (status, last_message_at DESC);
CREATE INDEX idx_feedback_tickets_member ON feedback_tickets (member_id, last_message_at DESC);
CREATE INDEX idx_feedback_tickets_assigned ON feedback_tickets (assigned_to, last_message_at DESC) WHERE assigned_to IS NOT NULL;
CREATE TRIGGER feedback_tickets_set_updated_at BEFORE UPDATE ON feedback_tickets FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Every message: the member's, an admin's reply, an internal note (admins only), or a system line
CREATE TABLE feedback_messages (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id        UUID NOT NULL REFERENCES feedback_tickets(id) ON DELETE RESTRICT,
  sender           TEXT NOT NULL CHECK (sender IN ('member', 'admin', 'system')),
  admin_id         UUID REFERENCES users(id) ON DELETE SET NULL,
  body             TEXT NOT NULL CHECK (char_length(trim(body)) BETWEEN 1 AND 5000),
  is_internal      BOOLEAN NOT NULL DEFAULT false,
  -- An admin reply's notification (inbox + push + email copy): its delivery is recorded there
  notification_id  UUID REFERENCES notifications(id) ON DELETE SET NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (NOT is_internal OR sender = 'admin'),
  CHECK (sender = 'admin' OR admin_id IS NULL)
);
CREATE INDEX idx_feedback_messages_ticket ON feedback_messages (ticket_id, created_at);

-- Screenshots sent by the member (private files; uploaded first, then attached to a message)
CREATE TABLE feedback_attachments (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id    UUID NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
  message_id   UUID REFERENCES feedback_messages(id) ON DELETE RESTRICT,
  storage_key  TEXT NOT NULL,
  preview_key  TEXT NOT NULL,
  width        INTEGER NOT NULL,
  height       INTEGER NOT NULL,
  size_bytes   INTEGER NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_feedback_attachments_message ON feedback_attachments (message_id) WHERE message_id IS NOT NULL;

-- Who changed what on a ticket (status, priority, category, assignment)
CREATE TABLE feedback_activity (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id   UUID NOT NULL REFERENCES feedback_tickets(id) ON DELETE RESTRICT,
  admin_id    UUID REFERENCES users(id) ON DELETE SET NULL,
  -- status | priority | category | assigned | reopened (by the member writing again)
  action      TEXT NOT NULL,
  old_value   TEXT,
  new_value   TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_feedback_activity_ticket ON feedback_activity (ticket_id, created_at);

-- An admin's reply in the member's inbox (and push / email copy)
ALTER TABLE notifications DROP CONSTRAINT notifications_kind_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_kind_check CHECK (kind IN (
  'card_approved', 'membership_renewed', 'renewal_reminder', 'membership_expired', 'admin_message',
  'new_offers', 'expiring_offer', 'partner_news', 'partner_application', 'support_reply'));

-- Who may answer: super admin always; the Admin role by default (change it on Permissions)
INSERT INTO permissions (key, group_key, name_en, name_ar, sort_order)
VALUES ('feedback.manage', 'feedback', 'Answer member feedback and issues', 'الرد على ملاحظات الأعضاء ومشاكلهم', 104)
ON CONFLICT (key) DO NOTHING;
INSERT INTO role_permissions (role_id, permission_key)
SELECT r.id, 'feedback.manage' FROM roles r WHERE r.key IN ('super_admin', 'admin')
ON CONFLICT DO NOTHING;
