-- One-time move for databases seeded before card types / members existed. The seed only sets
-- defaults for roles with no permissions, so existing roles are updated here instead.
INSERT INTO permissions (key, group_key, name_en, name_ar, sort_order) VALUES
  ('members.view',     'members',   'View members',                    'عرض الأعضاء',                            92),
  ('cardTypes.manage', 'cardTypes', 'Add, edit and delete card types', 'إضافة أنواع البطاقات وتعديلها وحذفها', 94)
ON CONFLICT (key) DO NOTHING;

-- Card requests an admin adds go to the super admin for approval
DELETE FROM role_permissions rp
USING roles r
WHERE rp.role_id = r.id AND r.key = 'admin' AND rp.permission_key = 'cardRequests.review';

-- Whoever sees card requests also sees the members they turn into
INSERT INTO role_permissions (role_id, permission_key)
SELECT rp.role_id, 'members.view' FROM role_permissions rp WHERE rp.permission_key = 'cardRequests.view'
ON CONFLICT DO NOTHING;

-- super_admin always has everything
INSERT INTO role_permissions (role_id, permission_key)
SELECT r.id, p.key FROM roles r CROSS JOIN permissions p
WHERE r.key = 'super_admin' AND p.key IN ('members.view', 'cardTypes.manage')
ON CONFLICT DO NOTHING;
