-- "Your interests": the sub-categories a member picks in the app (GET / PUT /your-interests). One row
-- per member and sub-category; never deleted: one taken out of the list is marked removed (removed_at)
-- and comes back if the member picks it again.
CREATE TABLE member_selected_interests (
  member_id    UUID NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
  category_id  UUID NOT NULL REFERENCES categories(id) ON DELETE RESTRICT,
  selected_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  removed_at   TIMESTAMPTZ,
  PRIMARY KEY (member_id, category_id)
);
CREATE INDEX idx_member_selected_interests_active ON member_selected_interests (member_id) WHERE removed_at IS NULL;
