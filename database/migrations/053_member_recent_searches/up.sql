-- The app's Search screen: each member's recent searches (one row per different search, the last
-- time and how often), also counted across members for "Trending Searches". Removing one, or "Clear
-- All", only marks them removed (kept); searching it again brings it back.
CREATE TABLE member_recent_searches (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id     UUID NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  query         TEXT NOT NULL CHECK (char_length(query) BETWEEN 1 AND 80),
  -- lower case, single spaces: "Ezdan  Mall" and "ezdan mall" are the same search
  query_key     TEXT NOT NULL CHECK (char_length(query_key) BETWEEN 1 AND 80),
  -- what the last time found (trending only counts searches that found something)
  result_count  INT NOT NULL DEFAULT 0 CHECK (result_count >= 0),
  search_count  INT NOT NULL DEFAULT 1 CHECK (search_count >= 1),
  searched_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  removed_at    TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX uq_member_recent_searches ON member_recent_searches (member_id, query_key);
CREATE INDEX idx_member_recent_searches_member ON member_recent_searches (member_id, searched_at DESC) WHERE removed_at IS NULL;
CREATE INDEX idx_member_recent_searches_trending ON member_recent_searches (searched_at DESC, query_key) WHERE result_count > 0;
