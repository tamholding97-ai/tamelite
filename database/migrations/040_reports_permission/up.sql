-- Reports section in the dashboard (Category Usage…). The super admin has every permission; it can
-- be given to other roles on the Permissions page.
INSERT INTO permissions (key, group_key, name_en, name_ar, sort_order)
VALUES ('reports.view', 'reports', 'View reports', 'عرض التقارير', 125)
ON CONFLICT (key) DO NOTHING;

CREATE INDEX IF NOT EXISTS idx_member_usage_category_events ON member_usage_events (occurred_at, member_id, category_id) WHERE kind = 'category';
