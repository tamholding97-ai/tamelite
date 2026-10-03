-- 1. Help & Support in the app: the questions (FAQ) and the Contact Support screen. "Deleting" a
--    question only marks it deleted (kept).
CREATE TABLE help_articles (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  question_en  TEXT NOT NULL CHECK (char_length(btrim(question_en)) BETWEEN 1 AND 200),
  question_ar  TEXT NOT NULL CHECK (char_length(btrim(question_ar)) BETWEEN 1 AND 200),
  answer_en    TEXT NOT NULL CHECK (char_length(btrim(answer_en)) BETWEEN 1 AND 4000),
  answer_ar    TEXT NOT NULL CHECK (char_length(btrim(answer_ar)) BETWEEN 1 AND 4000),
  sort_order   INT NOT NULL DEFAULT 0,
  status       TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  deleted_at   TIMESTAMPTZ,
  deleted_by   UUID REFERENCES users(id) ON DELETE SET NULL,
  created_by   UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_by   UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_help_articles_order ON help_articles (sort_order, created_at) WHERE deleted_at IS NULL;
CREATE TRIGGER help_articles_set_updated_at BEFORE UPDATE ON help_articles FOR EACH ROW EXECUTE FUNCTION set_updated_at();

INSERT INTO help_articles (question_en, question_ar, answer_en, answer_ar, sort_order) VALUES
  ('How do I use my membership card?', 'كيف أستخدم بطاقة العضوية؟',
   'Open an offer in the app at the partner and show your digital card to the staff before you pay.',
   'افتح العرض في التطبيق لدى الشريك وأظهر بطاقتك الرقمية للموظف قبل الدفع.', 10),
  ('How do I redeem an offer?', 'كيف أستخدم العرض؟',
   'Choose the offer, check its terms, and show it at the branch. The partner applies the discount on your bill.',
   'اختر العرض وراجع شروطه وأظهره في الفرع. يطبق الشريك الخصم على فاتورتك.', 20),
  ('Can I change my membership plan?', 'هل يمكنني تغيير خطة العضوية؟',
   'Yes. Contact our team and we will move you to the plan you choose.',
   'نعم. تواصل مع فريقنا وسننقلك إلى الخطة التي تختارها.', 30),
  ('How do I cancel my subscription?', 'كيف ألغي اشتراكي؟',
   'Write to our team from the email on your account and we will take care of it.',
   'راسل فريقنا من البريد الإلكتروني المسجل في حسابك وسنتولى الأمر.', 40);

-- The Contact Support screen (one row)
CREATE TABLE support_contact (
  id          INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  email       TEXT NOT NULL CHECK (char_length(email) BETWEEN 3 AND 254),
  title_en    TEXT NOT NULL CHECK (char_length(title_en) <= 100),
  title_ar    TEXT NOT NULL CHECK (char_length(title_ar) <= 100),
  text_en     TEXT NOT NULL CHECK (char_length(text_en) <= 500),
  text_ar     TEXT NOT NULL CHECK (char_length(text_ar) <= 500),
  tips_en     TEXT[] NOT NULL DEFAULT '{}' CHECK (cardinality(tips_en) <= 10),
  tips_ar     TEXT[] NOT NULL DEFAULT '{}' CHECK (cardinality(tips_ar) <= 10),
  updated_by  UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO support_contact (email, title_en, title_ar, text_en, text_ar, tips_en, tips_ar) VALUES (
  'hello@tamelite.com', 'We''re here to help', 'نحن هنا لمساعدتك',
  'Questions about your membership, an offer or your account? Write to our concierge team and we''ll get back to you by email.',
  'لديك سؤال عن عضويتك أو عرض أو حسابك؟ راسل فريق الكونسيرج وسنرد عليك عبر البريد الإلكتروني.',
  ARRAY['Write from the email on your Tam Elite account.', 'Tell us what happened and which offer or partner it''s about.', 'Attach a screenshot if something looks wrong.'],
  ARRAY['راسلنا من البريد الإلكتروني المسجل في حساب تام إيليت.', 'أخبرنا بما حدث وبالعرض أو الشريك المعني.', 'أرفق لقطة شاشة إذا بدا شيء غير صحيح.']
);

-- 2. Trending categories: what members used most in the last 30 days (opens of categories and of
--    partners, branches and offers in them; likes count more), per category. The admin can pin
--    categories to the top (in their order) or hide some.
CREATE VIEW category_trending_30d AS
WITH ev AS (
  SELECT id, kind, category_id, partner_id, branch_id, offer_id FROM member_usage_events
  WHERE occurred_at > now() - interval '30 days' AND kind IN ('category', 'partner', 'branch', 'offer')
), opens AS (
  SELECT id, category_id FROM ev WHERE kind = 'category'
  UNION
  SELECT ev.id, COALESCE(b.category_id, p.category_id) FROM ev
  JOIN partner_branches b ON b.id = ev.branch_id JOIN partners p ON p.id = b.partner_id
  WHERE ev.kind IN ('branch', 'offer') AND ev.branch_id IS NOT NULL
  UNION
  SELECT ev.id, pl.category_id FROM ev JOIN offer_places pl ON pl.offer_id = ev.offer_id
  WHERE ev.kind = 'offer' AND ev.branch_id IS NULL AND pl.category_id IS NOT NULL
  UNION
  SELECT ev.id, COALESCE(b.category_id, p.category_id) FROM ev
  JOIN partners p ON p.id = ev.partner_id JOIN partner_branches b ON b.partner_id = p.id AND b.status = 'active'
  WHERE ev.kind = 'partner'
), likes AS (
  SELECT DISTINCT 'o' || f.member_id || f.offer_id || pl.category_id AS id, pl.category_id FROM member_favorite_offers f
  JOIN offer_places pl ON pl.offer_id = f.offer_id
  WHERE f.removed_at IS NULL AND f.liked_at > now() - interval '30 days' AND pl.category_id IS NOT NULL
  UNION
  SELECT 'b' || f.member_id || f.branch_id, COALESCE(b.category_id, p.category_id) FROM member_favorite_branches f
  JOIN partner_branches b ON b.id = f.branch_id JOIN partners p ON p.id = b.partner_id
  WHERE f.removed_at IS NULL AND f.liked_at > now() - interval '30 days'
  UNION
  SELECT 'p' || f.member_id || f.partner_id, p.category_id FROM member_favorite_partners f
  JOIN partners p ON p.id = f.partner_id
  WHERE f.removed_at IS NULL AND f.liked_at > now() - interval '30 days' AND p.category_id IS NOT NULL
)
SELECT category_id, sum(opens)::int AS opens, sum(likes)::int AS likes FROM (
  SELECT category_id, count(*) AS opens, 0 AS likes FROM opens WHERE category_id IS NOT NULL GROUP BY category_id
  UNION ALL
  SELECT category_id, 0, count(*) FROM likes WHERE category_id IS NOT NULL GROUP BY category_id
) t GROUP BY category_id;

CREATE TABLE trending_category_settings (
  category_id  UUID PRIMARY KEY REFERENCES categories(id) ON DELETE CASCADE,
  -- pinned (fixed at the top, by position) | hidden (never shown) | auto (ranked by use)
  mode         TEXT NOT NULL CHECK (mode IN ('pinned', 'hidden', 'auto')),
  position     INT NOT NULL DEFAULT 0,
  updated_by   UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3. New brands: when a partner joined (first became active; partners from applications start inactive)
ALTER TABLE partners ADD COLUMN joined_at TIMESTAMPTZ;
UPDATE partners SET joined_at = created_at WHERE status = 'active';

-- Who manages Help & Support (the super admin has every permission)
INSERT INTO permissions (key, group_key, name_en, name_ar, sort_order)
VALUES ('support.manage', 'settings', 'Manage Help & Support', 'إدارة المساعدة والدعم', 115)
ON CONFLICT (key) DO NOTHING;
