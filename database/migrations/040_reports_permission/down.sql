DROP INDEX IF EXISTS idx_member_usage_category_events;
DELETE FROM role_permissions WHERE permission_key = 'reports.view';
DELETE FROM permissions WHERE key = 'reports.view';
