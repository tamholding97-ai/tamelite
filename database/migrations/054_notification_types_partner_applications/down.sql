-- Only for development: drops the applications, the types and the members' choices
DELETE FROM role_permissions WHERE permission_key IN ('partnerApplications.manage', 'notifications.settings');
DELETE FROM permissions WHERE key IN ('partnerApplications.manage', 'notifications.settings');
DROP TABLE IF EXISTS partner_applications;
ALTER TABLE notification_broadcasts DROP COLUMN IF EXISTS skipped, DROP COLUMN IF EXISTS type_key;
ALTER TABLE notifications DROP CONSTRAINT notifications_kind_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_kind_check CHECK (kind IN (
  'card_approved', 'membership_renewed', 'renewal_reminder', 'membership_expired', 'admin_message'));
DROP TABLE IF EXISTS member_notification_settings;
DROP TABLE IF EXISTS notification_types;
