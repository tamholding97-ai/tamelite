-- Invited admins get an emailed link to set their password (valid 48 hours); setting it makes
-- them active. The links share the table with "forgot password" links.
ALTER TABLE admin_password_resets
  ADD COLUMN purpose TEXT NOT NULL DEFAULT 'reset' CHECK (purpose IN ('reset', 'invite')),
  ADD COLUMN sent_by UUID REFERENCES users(id);
