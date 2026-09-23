-- Default organization settings (only if none exist yet).
INSERT INTO settings (id, organization_name, support_email, default_locale, session_timeout_minutes)
VALUES (1, 'Urban Point', 'support@temelite.com', 'en', 480)
ON CONFLICT (id) DO NOTHING;
