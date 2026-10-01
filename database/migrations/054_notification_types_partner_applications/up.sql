-- 1. Notification types. The super admin decides which are sent at all (is_active); the ones a member
--    may turn off appear as switches in the app's Notifications settings (default_on until they choose).
CREATE TABLE notification_types (
  key                  TEXT PRIMARY KEY CHECK (key ~ '^[a-z_]{2,40}$'),
  name_en              TEXT NOT NULL CHECK (char_length(name_en) BETWEEN 1 AND 60),
  name_ar              TEXT NOT NULL CHECK (char_length(name_ar) BETWEEN 1 AND 60),
  description_en       TEXT NOT NULL DEFAULT '' CHECK (char_length(description_en) <= 200),
  description_ar       TEXT NOT NULL DEFAULT '' CHECK (char_length(description_ar) <= 200),
  is_active            BOOLEAN NOT NULL DEFAULT true,
  member_can_turn_off  BOOLEAN NOT NULL DEFAULT true,
  default_on           BOOLEAN NOT NULL DEFAULT true,
  sort_order           INT NOT NULL DEFAULT 0,
  updated_by           UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO notification_types (key, name_en, name_ar, description_en, description_ar, member_can_turn_off, default_on, sort_order) VALUES
  ('new_offers', 'New Deals & Offers', 'العروض والصفقات الجديدة',
   'Get notified when new offers match your interests.', 'تلقَّ إشعارًا عند توفر عروض جديدة تناسب اهتماماتك.', true, true, 10),
  ('expiring_savings', 'Expiring Savings', 'توفير ينتهي قريبًا',
   'A reminder before your saved offers expire.', 'تذكير قبل انتهاء العروض المحفوظة لديك.', true, true, 20),
  ('partner_news', 'Partner News', 'أخبار الشركاء',
   'Updates from Tam Elite partners near you.', 'آخر أخبار شركاء تام إيليت القريبين منك.', true, false, 30),
  ('account', 'Account & Membership', 'الحساب والعضوية',
   'Your card, renewals and applications.', 'بطاقتك والتجديد والطلبات.', false, true, 40),
  ('announcements', 'Announcements', 'الإعلانات',
   'Important messages from Tam Elite.', 'رسائل مهمة من تام إيليت.', false, true, 50);

-- A member's own choice per type (no row = the type's default)
CREATE TABLE member_notification_settings (
  member_id   UUID NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  type_key    TEXT NOT NULL REFERENCES notification_types(key) ON UPDATE CASCADE ON DELETE CASCADE,
  enabled     BOOLEAN NOT NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (member_id, type_key)
);

-- New kinds of notifications, and the type each admin message is sent as
ALTER TABLE notifications DROP CONSTRAINT notifications_kind_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_kind_check CHECK (kind IN (
  'card_approved', 'membership_renewed', 'renewal_reminder', 'membership_expired', 'admin_message',
  'new_offers', 'expiring_offer', 'partner_news', 'partner_application'));
ALTER TABLE notification_broadcasts
  ADD COLUMN type_key TEXT NOT NULL DEFAULT 'announcements' REFERENCES notification_types(key) ON UPDATE CASCADE ON DELETE RESTRICT,
  -- members who didn't get it because they (or the type) had it switched off
  ADD COLUMN skipped INT NOT NULL DEFAULT 0;

-- 2. "Apply to Become a Partner" from the app: the super admin approves (a new, inactive partner is
--    created from it) or rejects it. Never deleted.
CREATE TABLE partner_applications (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id        UUID REFERENCES members(id) ON DELETE SET NULL,
  business_name    TEXT NOT NULL CHECK (char_length(btrim(business_name)) BETWEEN 2 AND 120),
  category_id      UUID NOT NULL REFERENCES categories(id) ON DELETE RESTRICT,
  locations_count  INT NOT NULL CHECK (locations_count BETWEEN 1 AND 1000),
  contact_name     TEXT NOT NULL CHECK (char_length(btrim(contact_name)) BETWEEN 2 AND 100),
  phone            TEXT NOT NULL CHECK (char_length(phone) BETWEEN 5 AND 20),
  email            TEXT NOT NULL CHECK (char_length(email) BETWEEN 3 AND 254),
  website          TEXT CHECK (website IS NULL OR char_length(website) <= 300),
  about            TEXT NOT NULL DEFAULT '' CHECK (char_length(about) <= 2000),
  status           TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  review_note      TEXT NOT NULL DEFAULT '' CHECK (char_length(review_note) <= 500),
  reviewed_by      UUID REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at      TIMESTAMPTZ,
  partner_id       UUID REFERENCES partners(id) ON DELETE SET NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_partner_applications_status ON partner_applications (status, created_at DESC);
CREATE INDEX idx_partner_applications_member ON partner_applications (member_id, created_at DESC) WHERE member_id IS NOT NULL;
CREATE TRIGGER partner_applications_set_updated_at BEFORE UPDATE ON partner_applications FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Who may review applications and switch notification types (the super admin has every permission)
INSERT INTO permissions (key, group_key, name_en, name_ar, sort_order) VALUES
  ('partnerApplications.manage', 'partners', 'Review partner applications', 'مراجعة طلبات الشركاء', 99),
  ('notifications.settings', 'notifications', 'Turn notification types on or off', 'تشغيل أو إيقاف أنواع الإشعارات', 101)
ON CONFLICT (key) DO NOTHING;
