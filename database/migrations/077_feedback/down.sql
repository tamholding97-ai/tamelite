-- Only for development (fails once a support reply notification exists)
DELETE FROM role_permissions WHERE permission_key = 'feedback.manage';
DELETE FROM permissions WHERE key = 'feedback.manage';
ALTER TABLE notifications DROP CONSTRAINT notifications_kind_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_kind_check CHECK (kind IN (
  'card_approved', 'membership_renewed', 'renewal_reminder', 'membership_expired', 'admin_message',
  'new_offers', 'expiring_offer', 'partner_news', 'partner_application'));
DROP TABLE feedback_activity;
DROP TABLE feedback_attachments;
DROP TABLE feedback_messages;
DROP TABLE feedback_tickets;
DROP SEQUENCE feedback_ticket_number_seq;
