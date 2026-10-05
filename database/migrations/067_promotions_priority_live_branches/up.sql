-- 1. Card types get a priority: which card is higher (1 = the lowest). Upgrades go to a higher one.
ALTER TABLE card_types ADD COLUMN priority INTEGER;
UPDATE card_types t SET priority = r.n
FROM (SELECT key, row_number() OVER (ORDER BY is_free DESC, price, sort_order, created_at)::int AS n FROM card_types) r
WHERE r.key = t.key;
ALTER TABLE card_types ALTER COLUMN priority SET NOT NULL;
ALTER TABLE card_types ADD CONSTRAINT card_types_priority_positive CHECK (priority > 0);
ALTER TABLE card_types ADD CONSTRAINT card_types_priority_key UNIQUE (priority) DEFERRABLE INITIALLY IMMEDIATE;
-- A card type added without a priority (e.g. by a script) becomes the highest
CREATE OR REPLACE FUNCTION card_types_default_priority() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.priority IS NULL THEN
    NEW.priority := (SELECT COALESCE(max(priority), 0) + 1 FROM card_types);
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER card_types_default_priority BEFORE INSERT ON card_types FOR EACH ROW EXECUTE FUNCTION card_types_default_priority();

-- 2. A branch is active only while it has an offer (active and in its dates; for all branches or for
-- it), and a partner only while it has an active branch. Both switch automatically; why one is
-- inactive is kept: 'manual' (by an admin: never switched back on automatically), 'no_offers' /
-- 'no_branches' (automatic: back on by themselves).
ALTER TABLE partner_branches ADD COLUMN inactive_reason TEXT CHECK (inactive_reason IN ('manual', 'no_offers'));
ALTER TABLE partners ADD COLUMN inactive_reason TEXT CHECK (inactive_reason IN ('manual', 'no_branches'));
UPDATE partner_branches SET inactive_reason = 'manual' WHERE status <> 'active';
UPDATE partners p SET inactive_reason = CASE
    WHEN EXISTS (SELECT 1 FROM partner_branches b WHERE b.partner_id = p.id AND b.status = 'active') THEN 'manual'
    ELSE 'no_branches' END
  WHERE p.status <> 'active';

CREATE OR REPLACE FUNCTION sync_live_status(p_partner UUID DEFAULT NULL, OUT branches_changed INTEGER, OUT partners_changed INTEGER)
LANGUAGE plpgsql AS $$
DECLARE n INTEGER;
BEGIN
  WITH has AS (
    SELECT b.id, b.status, b.inactive_reason,
           EXISTS (SELECT 1 FROM offers o
                   WHERE o.partner_id = b.partner_id AND o.status = 'active'
                     AND (o.valid_from IS NULL OR o.valid_from <= CURRENT_DATE) AND (o.valid_to IS NULL OR o.valid_to >= CURRENT_DATE)
                     AND (o.all_branches OR EXISTS (SELECT 1 FROM offer_branches ob WHERE ob.offer_id = o.id AND ob.branch_id = b.id))) AS has_offer
    FROM partner_branches b WHERE p_partner IS NULL OR b.partner_id = p_partner
  )
  UPDATE partner_branches b
  SET status = CASE WHEN h.has_offer THEN 'active' ELSE 'inactive' END,
      inactive_reason = CASE WHEN h.has_offer THEN NULL ELSE 'no_offers' END
  FROM has h
  WHERE h.id = b.id
    AND ((h.status = 'active' AND NOT h.has_offer) OR (h.status <> 'active' AND h.inactive_reason = 'no_offers' AND h.has_offer));
  GET DIAGNOSTICS n = ROW_COUNT;
  branches_changed := n;

  WITH has AS (
    SELECT p.id, p.status, p.inactive_reason,
           EXISTS (SELECT 1 FROM partner_branches b WHERE b.partner_id = p.id AND b.status = 'active') AS has_branch
    FROM partners p WHERE p_partner IS NULL OR p.id = p_partner
  )
  UPDATE partners p
  SET status = CASE WHEN h.has_branch THEN 'active' ELSE 'inactive' END,
      inactive_reason = CASE WHEN h.has_branch THEN NULL ELSE 'no_branches' END,
      -- The first time it's active is when it joined ("new brands" in the app)
      joined_at = CASE WHEN h.has_branch THEN COALESCE(p.joined_at, now()) ELSE p.joined_at END
  FROM has h
  WHERE h.id = p.id
    AND ((h.status = 'active' AND NOT h.has_branch) OR (h.status <> 'active' AND h.inactive_reason = 'no_branches' AND h.has_branch));
  GET DIAGNOSTICS n = ROW_COUNT;
  partners_changed := n;
END;
$$;

SELECT * FROM sync_live_status();

-- 3. Partner Promotions: a picture for an active partner, shown in the app from its start date to its
-- end date (both included). After the end date it becomes inactive by itself; the super admin can
-- also make it inactive. Never deleted: "delete" marks it removed.
CREATE TABLE partner_promotions (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id       UUID NOT NULL REFERENCES partners(id) ON DELETE RESTRICT,
  starts_on        DATE NOT NULL,
  ends_on          DATE NOT NULL,
  status           TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'removed')),
  -- inactive: 'manual' (the super admin) or 'ended' (its end date passed)
  inactive_reason  TEXT CHECK (inactive_reason IN ('manual', 'ended')),
  sort_order       INTEGER NOT NULL DEFAULT 0,
  created_by       UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_by       UUID REFERENCES users(id) ON DELETE SET NULL,
  removed_by       UUID REFERENCES users(id) ON DELETE SET NULL,
  removed_at       TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT partner_promotions_dates CHECK (ends_on >= starts_on)
);
CREATE INDEX idx_partner_promotions_live ON partner_promotions (starts_on, ends_on) WHERE status = 'active';
CREATE TRIGGER partner_promotions_set_updated_at BEFORE UPDATE ON partner_promotions FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE attachments DROP CONSTRAINT attachments_owner_type_check;
ALTER TABLE attachments ADD CONSTRAINT attachments_owner_type_check
  CHECK (owner_type IN ('category', 'offer', 'partner', 'branch', 'member', 'card_type', 'promotion'));

INSERT INTO permissions (key, group_key, name_en, name_ar, sort_order) VALUES
  ('promotions.manage', 'offers', 'Manage partner promotions', 'إدارة عروض الشركاء الترويجية', 102)
ON CONFLICT (key) DO NOTHING;

-- 4. Every notification also goes by email (when the member has one): how that went
ALTER TABLE notifications ADD COLUMN email_status TEXT CHECK (email_status IN ('sent', 'failed', 'no_email', 'not_configured', 'skipped'));
ALTER TABLE notifications ADD COLUMN emailed_at TIMESTAMPTZ;
