-- Only for development
DELETE FROM role_permissions WHERE permission_key IN ('partnerUsers.manage', 'redemptionRules.manage');
DELETE FROM permissions WHERE key IN ('partnerUsers.manage', 'redemptionRules.manage');
DROP FUNCTION IF EXISTS redeem_available_again(TEXT, TIMESTAMPTZ);
DROP TRIGGER IF EXISTS card_types_give_redemption_rule ON card_types;
DROP FUNCTION IF EXISTS give_redemption_rule();
DROP TABLE IF EXISTS redemption_rules;
ALTER TABLE offer_redemptions DROP COLUMN IF EXISTS partner_user_id, DROP COLUMN IF EXISTS scan_id, DROP COLUMN IF EXISTS source;
DROP TABLE IF EXISTS qr_scans;
DROP TABLE IF EXISTS partner_user_sign_ins;
DROP TABLE IF EXISTS partner_user_sessions;
DROP TABLE IF EXISTS partner_users;
DROP TRIGGER IF EXISTS members_give_qr ON members;
DROP FUNCTION IF EXISTS give_member_qr();
DROP TABLE IF EXISTS member_qr_codes;
DROP FUNCTION IF EXISTS new_member_qr_token();
