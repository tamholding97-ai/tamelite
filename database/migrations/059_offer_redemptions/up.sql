-- Offer redemptions. Two steps in the app:
--   1. "Redeem Offer" (POST /offers/{id}/claim): the server makes a claim with a unique idempotency
--      key, status 'pending', valid for 10 minutes.
--   2. The partner's staff type their 4-digit partner code (POST /offers/verify-partner-code with the key):
--      a right code redeems it once ('redeemed'); repeating the key is rejected, never redeemed twice.
-- A redeemed offer can't be redeemed again by that member for one month (available_again_at).
-- Rows are never deleted: a mistaken redemption is voided in the dashboard (kept, with who and why).
CREATE TABLE offer_redemptions (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  idempotency_key     UUID NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  -- pending (waiting for the partner code) | redeemed | expired (10 minutes passed) |
  -- failed (too many wrong codes) | void (cancelled in the dashboard after redeeming)
  status              TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'redeemed', 'expired', 'failed', 'void')),

  -- Who
  member_id           UUID NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
  member_name         TEXT,
  card_number         TEXT,
  card_type_key       TEXT,

  -- What (as it was at that moment)
  offer_id            UUID NOT NULL REFERENCES offers(id) ON DELETE RESTRICT,
  offer_title_en      TEXT NOT NULL,
  offer_title_ar      TEXT NOT NULL,
  original_price      NUMERIC(10, 2),
  offer_price         NUMERIC(10, 2),
  savings             NUMERIC(10, 2),
  currency            TEXT NOT NULL DEFAULT 'QAR',

  -- Where
  partner_id          UUID NOT NULL REFERENCES partners(id) ON DELETE RESTRICT,
  partner_name        TEXT NOT NULL,
  branch_id           UUID REFERENCES partner_branches(id) ON DELETE SET NULL,
  branch_name         TEXT,
  latitude            NUMERIC(9, 6),
  longitude           NUMERIC(9, 6),
  distance_m          INT,

  -- With what
  device_id           TEXT,
  platform            TEXT,
  app_version         TEXT,
  ip                  TEXT,
  locale              TEXT,

  -- When
  claimed_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at          TIMESTAMPTZ NOT NULL DEFAULT now() + interval '10 minutes',
  code_attempts       INT NOT NULL DEFAULT 0,
  last_attempt_at     TIMESTAMPTZ,
  redeemed_at         TIMESTAMPTZ,
  available_again_at  TIMESTAMPTZ,

  voided_at           TIMESTAMPTZ,
  voided_by           UUID REFERENCES users(id) ON DELETE SET NULL,
  void_reason         TEXT,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (status <> 'redeemed' OR (redeemed_at IS NOT NULL AND available_again_at IS NOT NULL))
);
CREATE INDEX idx_offer_redemptions_member_offer ON offer_redemptions (member_id, offer_id, available_again_at) WHERE status = 'redeemed';
CREATE INDEX idx_offer_redemptions_redeemed ON offer_redemptions (redeemed_at DESC) WHERE redeemed_at IS NOT NULL;
CREATE INDEX idx_offer_redemptions_partner ON offer_redemptions (partner_id, redeemed_at DESC);
CREATE INDEX idx_offer_redemptions_offer ON offer_redemptions (offer_id, redeemed_at DESC);
CREATE TRIGGER offer_redemptions_set_updated_at BEFORE UPDATE ON offer_redemptions FOR EACH ROW EXECUTE FUNCTION set_updated_at();

INSERT INTO permissions (key, group_key, name_en, name_ar, sort_order)
VALUES ('redemptions.manage', 'offers', 'See redemptions and void mistaken ones', 'عرض الاستخدامات وإلغاء الخاطئ منها', 99)
ON CONFLICT (key) DO NOTHING;

-- Trending categories: redemptions count too (redeems column added at the end)
CREATE OR REPLACE VIEW category_trending_30d AS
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
), redeems AS (
  -- At a branch: its category; otherwise the categories the offer is in
  SELECT r.id::text AS id, COALESCE(b.category_id, p.category_id) AS category_id FROM offer_redemptions r
  JOIN partner_branches b ON b.id = r.branch_id JOIN partners p ON p.id = b.partner_id
  WHERE r.status = 'redeemed' AND r.redeemed_at > now() - interval '30 days'
  UNION
  SELECT DISTINCT r.id::text || pl.category_id, pl.category_id FROM offer_redemptions r JOIN offer_places pl ON pl.offer_id = r.offer_id
  WHERE r.status = 'redeemed' AND r.redeemed_at > now() - interval '30 days' AND r.branch_id IS NULL AND pl.category_id IS NOT NULL
)
SELECT category_id, sum(opens)::int AS opens, sum(likes)::int AS likes, sum(redeems)::int AS redeems FROM (
  SELECT category_id, count(*) AS opens, 0 AS likes, 0 AS redeems FROM opens WHERE category_id IS NOT NULL GROUP BY category_id
  UNION ALL
  SELECT category_id, 0, count(*), 0 FROM likes WHERE category_id IS NOT NULL GROUP BY category_id
  UNION ALL
  SELECT category_id, 0, 0, count(*) FROM redeems WHERE category_id IS NOT NULL GROUP BY category_id
) t GROUP BY category_id;
