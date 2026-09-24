-- Editing and deleting card requests: super admin only by default (the seed gives super_admin
-- every permission; no other role gets this one).
INSERT INTO permissions (key, group_key, name_en, name_ar, sort_order) VALUES
  ('cardRequests.manage', 'cardRequests', 'Edit and delete card requests', 'تعديل طلبات البطاقات وحذفها', 91)
ON CONFLICT (key) DO NOTHING;

INSERT INTO role_permissions (role_id, permission_key)
SELECT r.id, 'cardRequests.manage' FROM roles r WHERE r.key = 'super_admin'
ON CONFLICT DO NOTHING;
