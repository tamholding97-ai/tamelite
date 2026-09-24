INSERT INTO role_permissions (role_id, permission_key)
SELECT r.id, 'cardRequests.review' FROM roles r
WHERE r.key = 'admin' AND EXISTS (SELECT 1 FROM permissions WHERE key = 'cardRequests.review')
ON CONFLICT DO NOTHING;

DELETE FROM permissions WHERE key IN ('members.view', 'cardTypes.manage');
