-- Deleting a card request or a member only marks it deleted (who and when); the row stays.

ALTER TABLE card_requests DROP CONSTRAINT card_requests_status_check;
ALTER TABLE card_requests ADD CONSTRAINT card_requests_status_check
  CHECK (status IN ('pending', 'approved', 'rejected', 'deleted'));
ALTER TABLE card_requests
  ADD COLUMN deleted_at TIMESTAMPTZ,
  ADD COLUMN deleted_by UUID REFERENCES users(id) ON DELETE SET NULL;

ALTER TABLE members DROP CONSTRAINT members_status_check;
ALTER TABLE members ADD CONSTRAINT members_status_check
  CHECK (status IN ('waiting', 'active', 'suspended', 'deleted'));
ALTER TABLE members
  ADD COLUMN deleted_at TIMESTAMPTZ,
  ADD COLUMN deleted_by UUID REFERENCES users(id) ON DELETE SET NULL;

-- A deleted member no longer holds their email / mobile number, so the person can register again
DROP INDEX members_email_unique;
CREATE UNIQUE INDEX members_email_unique ON members (lower(email)) WHERE status <> 'deleted';
DROP INDEX members_phone_unique;
CREATE UNIQUE INDEX members_phone_unique
  ON members (regexp_replace(phone, '[^0-9+]', '', 'g'))
  WHERE phone IS NOT NULL AND phone <> '' AND status <> 'deleted';

-- Editing and deleting members: super admin only by default
INSERT INTO permissions (key, group_key, name_en, name_ar, sort_order) VALUES
  ('members.manage', 'members', 'Edit and delete members', 'تعديل الأعضاء وحذفهم', 93)
ON CONFLICT (key) DO NOTHING;
INSERT INTO role_permissions (role_id, permission_key)
SELECT r.id, 'members.manage' FROM roles r WHERE r.key = 'super_admin'
ON CONFLICT DO NOTHING;
