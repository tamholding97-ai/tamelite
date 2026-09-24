-- Members can sign in to the mobile app. Admin-created members start with a temporary password.
ALTER TABLE members
  ADD COLUMN password_hash         TEXT,
  ADD COLUMN must_change_password  BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN source                TEXT NOT NULL DEFAULT 'mobile_app' CHECK (source IN ('mobile_app', 'admin_request'));

CREATE INDEX idx_members_source ON members (source);

-- Which admin added a card request from the dashboard (NULL when it came from the app)
ALTER TABLE card_requests
  ADD COLUMN requested_by UUID REFERENCES users(id) ON DELETE SET NULL;
