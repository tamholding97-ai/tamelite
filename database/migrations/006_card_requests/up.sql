CREATE TABLE card_requests (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id     UUID REFERENCES members(id) ON DELETE SET NULL,
  name          TEXT NOT NULL,
  email         TEXT NOT NULL,
  phone         TEXT,
  card_type     TEXT NOT NULL CHECK (card_type IN ('basic', 'premium', 'vip')),
  status        TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  note          TEXT,
  reviewed_by   UUID REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at   TIMESTAMPTZ,
  requested_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_card_requests_status_requested ON card_requests (status, requested_at DESC);
CREATE INDEX idx_card_requests_requested ON card_requests (requested_at DESC);
CREATE INDEX idx_card_requests_member_id ON card_requests (member_id);

CREATE TRIGGER card_requests_set_updated_at BEFORE UPDATE ON card_requests
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
