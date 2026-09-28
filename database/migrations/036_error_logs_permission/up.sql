-- Error Logs menu in the dashboard: who can read api_error_logs. The super admin has every
-- permission; it can be given to other roles on the Permissions page.
INSERT INTO permissions (key, group_key, name_en, name_ar, sort_order)
VALUES ('errorLogs.view', 'errorLogs', 'View error logs', 'عرض سجل الأخطاء', 130)
ON CONFLICT (key) DO NOTHING;

CREATE INDEX IF NOT EXISTS idx_api_error_logs_source ON api_error_logs (source, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_api_error_logs_severity ON api_error_logs (severity, occurred_at DESC);
