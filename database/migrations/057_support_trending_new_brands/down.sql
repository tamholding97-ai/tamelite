-- Only for development
DELETE FROM role_permissions WHERE permission_key = 'support.manage';
DELETE FROM permissions WHERE key = 'support.manage';
ALTER TABLE partners DROP COLUMN IF EXISTS joined_at;
DROP TABLE IF EXISTS trending_category_settings;
DROP VIEW IF EXISTS category_trending_30d;
DROP TABLE IF EXISTS support_contact;
DROP TABLE IF EXISTS help_articles;
