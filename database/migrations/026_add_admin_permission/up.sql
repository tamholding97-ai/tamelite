-- "Add admin": create an active admin with a password directly, instead of emailing an invitation,
-- and set a new password for any other admin.
-- Only the super admin has it (the super admin role always has every permission); a super admin
-- can give it to other roles on the Permissions page.
INSERT INTO permissions (key, group_key, name_en, name_ar, sort_order)
VALUES ('users.addDirect', 'users', 'Add admins and set their passwords', 'إضافة المسؤولين وتعيين كلمات مرورهم', 25)
ON CONFLICT (key) DO NOTHING;
