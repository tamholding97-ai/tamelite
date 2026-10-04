-- Redeeming by QR, scanned by the partner's staff in the partner app (built separately):
--   * the app QR: the member taps "Redeem Offer" on an offer -> a one-time QR for that claim (5 minutes)
--   * the card QR: one QR per member, printed on the physical card (and shown in the app); the
--     staff member picks which of their offers the member is using
-- Every scan is kept (whatever the result), and every redemption records who scanned it.

-- 1. One QR per member (the card). Replacing it (lost card) keeps the old one, marked replaced.
CREATE FUNCTION new_member_qr_token() RETURNS TEXT LANGUAGE sql VOLATILE AS $$
  SELECT replace(gen_random_uuid()::text, '-', '')
$$;

CREATE TABLE member_qr_codes (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id       UUID NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
  token           TEXT NOT NULL UNIQUE DEFAULT new_member_qr_token() CHECK (token ~ '^[0-9a-f]{32}$'),
  status          TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'replaced')),
  issued_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  replaced_at     TIMESTAMPTZ,
  replaced_by     UUID REFERENCES users(id) ON DELETE SET NULL,
  replace_reason  TEXT
);
CREATE UNIQUE INDEX member_qr_codes_one_active ON member_qr_codes (member_id) WHERE status = 'active';

INSERT INTO member_qr_codes (member_id) SELECT id FROM members ORDER BY created_at;

CREATE FUNCTION give_member_qr() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO member_qr_codes (member_id) VALUES (NEW.id);
  RETURN NEW;
END $$;
CREATE TRIGGER members_give_qr AFTER INSERT ON members FOR EACH ROW EXECUTE FUNCTION give_member_qr();

-- 2. Partner app accounts: a partner's staff (optionally tied to one branch). Never deleted.
CREATE TABLE partner_users (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id           UUID NOT NULL REFERENCES partners(id) ON DELETE RESTRICT,
  branch_id            UUID REFERENCES partner_branches(id) ON DELETE SET NULL,
  name                 TEXT NOT NULL CHECK (char_length(btrim(name)) BETWEEN 2 AND 100),
  email                TEXT NOT NULL CHECK (char_length(email) BETWEEN 3 AND 254),
  password_hash        TEXT NOT NULL,
  status               TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  password_changed_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_login_at        TIMESTAMPTZ,
  created_by           UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_by           UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX partner_users_email_key ON partner_users (lower(email));
CREATE INDEX idx_partner_users_partner ON partner_users (partner_id);
CREATE TRIGGER partner_users_set_updated_at BEFORE UPDATE ON partner_users FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Their sign-ins (refresh tokens, rotated on every use; a reused one ends the whole sign-in)
CREATE TABLE partner_user_sessions (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_user_id  UUID NOT NULL REFERENCES partner_users(id) ON DELETE CASCADE,
  family_id         UUID NOT NULL,
  token_hash        TEXT NOT NULL UNIQUE,
  device_id         TEXT,
  expires_at        TIMESTAMPTZ NOT NULL,
  revoked_at        TIMESTAMPTZ,
  revoked_reason    TEXT,
  replaced_by       UUID,
  last_used_at      TIMESTAMPTZ,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_partner_user_sessions_family ON partner_user_sessions (family_id);

CREATE TABLE partner_user_sign_ins (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_user_id  UUID REFERENCES partner_users(id) ON DELETE SET NULL,
  email_attempted   TEXT,
  success           BOOLEAN NOT NULL,
  failure_code      TEXT,
  ip                TEXT,
  device_id         TEXT,
  platform          TEXT,
  app_version       TEXT,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3. Every scan in the partner app, whatever the result
CREATE TABLE qr_scans (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_user_id  UUID NOT NULL REFERENCES partner_users(id) ON DELETE RESTRICT,
  partner_id        UUID NOT NULL REFERENCES partners(id) ON DELETE RESTRICT,
  branch_id         UUID REFERENCES partner_branches(id) ON DELETE SET NULL,
  -- app (a one-time QR for one offer) | card (the member's card) | unknown
  qr_kind           TEXT NOT NULL CHECK (qr_kind IN ('app', 'card', 'unknown')),
  member_id         UUID REFERENCES members(id) ON DELETE SET NULL,
  member_qr_id      UUID REFERENCES member_qr_codes(id) ON DELETE SET NULL,
  claim_id          UUID REFERENCES offer_redemptions(id) ON DELETE SET NULL,
  offer_id          UUID REFERENCES offers(id) ON DELETE SET NULL,
  -- ok | invalid_qr | replaced_qr | member_inactive | claim_expired | claim_used | other_partner |
  -- offer_unavailable | offer_locked | already_redeemed | partner_inactive | branch_required
  result            TEXT NOT NULL,
  -- An ok scan can be confirmed once, within 5 minutes
  expires_at        TIMESTAMPTZ NOT NULL DEFAULT now() + interval '5 minutes',
  used_at           TIMESTAMPTZ,
  redemption_id     UUID REFERENCES offer_redemptions(id) ON DELETE SET NULL,
  device_id         TEXT,
  platform          TEXT,
  app_version       TEXT,
  ip                TEXT,
  scanned_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_qr_scans_partner ON qr_scans (partner_id, scanned_at DESC);
CREATE INDEX idx_qr_scans_member ON qr_scans (member_id, scanned_at DESC);
CREATE INDEX idx_qr_scans_time ON qr_scans (scanned_at DESC);

-- 4. Redemptions: how (app QR, card QR, or the earlier partner code) and by whom
ALTER TABLE offer_redemptions
  ADD COLUMN source TEXT NOT NULL DEFAULT 'app_qr' CHECK (source IN ('app_qr', 'card_qr', 'code')),
  ADD COLUMN scan_id UUID REFERENCES qr_scans(id) ON DELETE SET NULL,
  ADD COLUMN partner_user_id UUID REFERENCES partner_users(id) ON DELETE SET NULL;
UPDATE offer_redemptions SET source = 'code' WHERE status <> 'pending';
CREATE INDEX idx_offer_redemptions_partner_user ON offer_redemptions (partner_user_id, redeemed_at DESC);

-- 5. How long an offer is blocked for a member after they redeem it, per card type (default 1 month;
--    0 = can be redeemed again straight away). Every card type has a row, new ones automatically.
CREATE TABLE redemption_rules (
  card_type_key  TEXT PRIMARY KEY REFERENCES card_types(key) ON UPDATE CASCADE ON DELETE CASCADE,
  block_amount   INT NOT NULL DEFAULT 1 CHECK (block_amount BETWEEN 0 AND 365),
  block_unit     TEXT NOT NULL DEFAULT 'month' CHECK (block_unit IN ('day', 'week', 'month', 'year')),
  updated_by     UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO redemption_rules (card_type_key) SELECT key FROM card_types ON CONFLICT DO NOTHING;
CREATE TRIGGER redemption_rules_set_updated_at BEFORE UPDATE ON redemption_rules FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE FUNCTION give_redemption_rule() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO redemption_rules (card_type_key) VALUES (NEW.key) ON CONFLICT DO NOTHING;
  RETURN NEW;
END $$;
CREATE TRIGGER card_types_give_redemption_rule AFTER INSERT ON card_types FOR EACH ROW EXECUTE FUNCTION give_redemption_rule();

-- When an offer redeemed now by a member on this card type can be redeemed again (1 month without a rule)
CREATE FUNCTION redeem_available_again(plan TEXT, at TIMESTAMPTZ) RETURNS TIMESTAMPTZ LANGUAGE sql STABLE AS $$
  SELECT at + COALESCE((
    SELECT CASE r.block_unit
             WHEN 'day' THEN make_interval(days => r.block_amount)
             WHEN 'week' THEN make_interval(weeks => r.block_amount)
             WHEN 'month' THEN make_interval(months => r.block_amount)
             ELSE make_interval(years => r.block_amount)
           END
    FROM redemption_rules r WHERE r.card_type_key = plan), interval '1 month')
$$;

INSERT INTO permissions (key, group_key, name_en, name_ar, sort_order) VALUES
  ('partnerUsers.manage', 'offers', 'Manage partners'' partner app accounts', 'إدارة حسابات تطبيق الشريك للشركاء', 100),
  ('redemptionRules.manage', 'offers', 'Set how long a redeemed offer is blocked per card type', 'تحديد مدة حظر العرض بعد استخدامه لكل نوع بطاقة', 101)
ON CONFLICT (key) DO NOTHING;
