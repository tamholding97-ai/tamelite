-- Roles can be added, edited, made inactive and deleted from the dashboard. Nothing is removed:
-- "deleted" hides the role everywhere but keeps the row. Only active roles can be given to admins.
ALTER TABLE roles
  ADD COLUMN status     TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'deleted')),
  ADD COLUMN updated_by UUID REFERENCES users(id) ON DELETE SET NULL;
