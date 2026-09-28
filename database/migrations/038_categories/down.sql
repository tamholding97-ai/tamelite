DELETE FROM role_permissions WHERE permission_key = 'categories.manage';
DELETE FROM permissions WHERE key = 'categories.manage';
DROP TABLE IF EXISTS member_usage_events;
DROP TABLE IF EXISTS category_card_types;
DROP TABLE IF EXISTS categories;
