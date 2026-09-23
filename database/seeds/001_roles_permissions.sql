-- Baseline roles and permissions. Safe to run repeatedly:
-- names are refreshed, but a role's permission set is only filled in the first time,
-- so changes made on the dashboard's Permissions page are kept. super_admin always gets everything.

INSERT INTO permissions (key, group_key, name_en, name_ar, sort_order) VALUES
  ('users.view',           'users',        'View admins',              'عرض المسؤولين',           10),
  ('users.create',         'users',        'Invite admins',            'دعوة المسؤولين',          20),
  ('users.edit',           'users',        'Change admin roles',       'تغيير أدوار المسؤولين',   30),
  ('users.suspend',        'users',        'Suspend admins',           'إيقاف المسؤولين',         40),
  ('roles.view',           'roles',        'View roles',               'عرض الأدوار',             50),
  ('roles.manage',         'roles',        'Manage roles and permissions', 'إدارة الأدوار والصلاحيات', 60),
  ('cardRequests.view',    'cardRequests', 'View card requests',       'عرض طلبات البطاقات',      70),
  ('cardRequests.create',  'cardRequests', 'Add card requests',        'إضافة طلبات البطاقات',    80),
  ('cardRequests.review',  'cardRequests', 'Approve or reject card requests', 'قبول أو رفض طلبات البطاقات', 90),
  ('notifications.send',   'notifications','Send notifications',       'إرسال الإشعارات',        100),
  ('settings.view',        'settings',     'View settings',            'عرض الإعدادات',          110),
  ('settings.manage',      'settings',     'Change settings',          'تغيير الإعدادات',        120)
ON CONFLICT (key) DO UPDATE
  SET group_key = EXCLUDED.group_key, name_en = EXCLUDED.name_en, name_ar = EXCLUDED.name_ar, sort_order = EXCLUDED.sort_order;

INSERT INTO roles (key, name_en, name_ar, description_en, description_ar, sort_order) VALUES
  ('super_admin', 'Admin',   'مسؤول', 'Full access to every module and setting.',  'صلاحية كاملة على جميع الوحدات والإعدادات.', 10),
  ('manager',     'Manager', 'مدير',  'Manages admins and day-to-day operations.', 'يدير المسؤولين والعمليات اليومية.',          20),
  ('editor',      'Editor',  'محرر',  'Creates and updates content.',              'ينشئ المحتوى ويحدّثه.',                      30),
  ('viewer',      'Viewer',  'مشاهد', 'Read-only access to reports.',              'صلاحية قراءة فقط للتقارير.',                 40)
ON CONFLICT (key) DO UPDATE
  SET name_en = EXCLUDED.name_en, name_ar = EXCLUDED.name_ar,
      description_en = EXCLUDED.description_en, description_ar = EXCLUDED.description_ar,
      sort_order = EXCLUDED.sort_order;

-- super_admin: always every permission
INSERT INTO role_permissions (role_id, permission_key)
SELECT r.id, p.key FROM roles r CROSS JOIN permissions p
WHERE r.key = 'super_admin'
ON CONFLICT DO NOTHING;

-- Other roles: defaults, only for roles that have no permissions yet
WITH defaults (role_key, permission_key) AS (
  VALUES
    ('manager', 'users.view'), ('manager', 'users.create'), ('manager', 'users.edit'), ('manager', 'users.suspend'),
    ('manager', 'roles.view'), ('manager', 'cardRequests.view'), ('manager', 'cardRequests.create'),
    ('manager', 'cardRequests.review'), ('manager', 'notifications.send'), ('manager', 'settings.view'),
    ('editor', 'users.view'), ('editor', 'cardRequests.view'), ('editor', 'cardRequests.create'),
    ('editor', 'notifications.send'), ('editor', 'settings.view'),
    ('viewer', 'users.view'), ('viewer', 'roles.view'), ('viewer', 'cardRequests.view'), ('viewer', 'settings.view')
)
INSERT INTO role_permissions (role_id, permission_key)
SELECT r.id, d.permission_key
FROM defaults d
JOIN roles r ON r.key = d.role_key
WHERE NOT EXISTS (SELECT 1 FROM role_permissions rp WHERE rp.role_id = r.id)
ON CONFLICT DO NOTHING;
