-- A branch can have its own logo (attachments owner_type 'branch', purpose 'logo'); without one the app
-- shows its partner's logo.
ALTER TABLE attachments DROP CONSTRAINT attachments_owner_type_check;
ALTER TABLE attachments ADD CONSTRAINT attachments_owner_type_check CHECK (owner_type IN ('category', 'offer', 'partner', 'branch'));
