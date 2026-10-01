-- My List for places: the partners and branches a member liked (like the liked offers). Removing sets
-- removed_at; liking again clears it. Only active ones are shown in the app; the likes are kept.
CREATE TABLE member_favorite_partners (
  member_id   UUID NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  partner_id  UUID NOT NULL REFERENCES partners(id) ON DELETE RESTRICT,
  liked_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  removed_at  TIMESTAMPTZ,
  PRIMARY KEY (member_id, partner_id)
);
CREATE INDEX idx_member_favorite_partners_list ON member_favorite_partners (member_id, liked_at DESC) WHERE removed_at IS NULL;
CREATE INDEX idx_member_favorite_partners_partner ON member_favorite_partners (partner_id) WHERE removed_at IS NULL;

CREATE TABLE member_favorite_branches (
  member_id   UUID NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  branch_id   UUID NOT NULL REFERENCES partner_branches(id) ON DELETE RESTRICT,
  liked_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  removed_at  TIMESTAMPTZ,
  PRIMARY KEY (member_id, branch_id)
);
CREATE INDEX idx_member_favorite_branches_list ON member_favorite_branches (member_id, liked_at DESC) WHERE removed_at IS NULL;
CREATE INDEX idx_member_favorite_branches_branch ON member_favorite_branches (branch_id) WHERE removed_at IS NULL;
