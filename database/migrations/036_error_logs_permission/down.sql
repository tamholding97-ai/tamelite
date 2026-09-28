DROP INDEX IF EXISTS idx_api_error_logs_severity;
DROP INDEX IF EXISTS idx_api_error_logs_source;
DELETE FROM role_permissions WHERE permission_key = 'errorLogs.view';
DELETE FROM permissions WHERE key = 'errorLogs.view';
