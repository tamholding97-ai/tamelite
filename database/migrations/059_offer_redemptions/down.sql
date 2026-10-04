-- Only for development
DELETE FROM role_permissions WHERE permission_key = 'redemptions.manage';
DELETE FROM permissions WHERE key = 'redemptions.manage';
DROP VIEW IF EXISTS category_trending_30d;
DROP TABLE IF EXISTS offer_redemptions;
