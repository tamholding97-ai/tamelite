-- "Popular" in the app: besides category and screen opens, member_usage_events now also records
-- when a member opens a partner, a branch or an offer, and which places / offers came up in their
-- searches. Counted over all members (the last 90 days) to sort lists by popularity.
ALTER TABLE member_usage_events
  DROP CONSTRAINT member_usage_events_kind_check,
  DROP CONSTRAINT member_usage_events_check;

ALTER TABLE member_usage_events
  ADD COLUMN partner_id  UUID REFERENCES partners(id) ON DELETE CASCADE,
  ADD COLUMN branch_id   UUID REFERENCES partner_branches(id) ON DELETE CASCADE,
  ADD COLUMN offer_id    UUID REFERENCES offers(id) ON DELETE CASCADE,
  ADD COLUMN search_text TEXT CHECK (char_length(search_text) <= 80),
  ADD CONSTRAINT member_usage_events_kind_check CHECK (kind IN ('category', 'screen', 'partner', 'branch', 'offer', 'search')),
  -- category: the category opened; partner / branch / offer: what was opened (with its partner, and
  -- the branch it was opened at); search: what the search found, with the words searched
  ADD CONSTRAINT member_usage_events_check CHECK ((kind = 'category') = (category_id IS NOT NULL)),
  ADD CONSTRAINT member_usage_events_opened_check CHECK (
    (kind <> 'partner' OR partner_id IS NOT NULL) AND
    (kind <> 'branch' OR (branch_id IS NOT NULL AND partner_id IS NOT NULL)) AND
    (kind <> 'offer' OR (offer_id IS NOT NULL AND partner_id IS NOT NULL)) AND
    (kind <> 'search' OR (search_text IS NOT NULL AND (partner_id IS NOT NULL OR offer_id IS NOT NULL)))
  );

CREATE INDEX idx_member_usage_partner_time ON member_usage_events (partner_id, occurred_at DESC) WHERE partner_id IS NOT NULL;
CREATE INDEX idx_member_usage_branch_time ON member_usage_events (branch_id, occurred_at DESC) WHERE branch_id IS NOT NULL;
CREATE INDEX idx_member_usage_offer_time ON member_usage_events (offer_id, occurred_at DESC) WHERE offer_id IS NOT NULL;
