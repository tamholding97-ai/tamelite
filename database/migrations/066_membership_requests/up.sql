-- Every paid membership change the member makes in the app (choose, upgrade, renew) is a request with
-- its price. Until payments are connected (PAYMENTS_ENABLED) it completes at once; afterwards it waits
-- for the payment ('pending_payment', 30 minutes). A member has at most one pending request at a time.
CREATE TABLE membership_requests (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id          UUID NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
  kind               TEXT NOT NULL CHECK (kind IN ('choose', 'upgrade', 'renew')),
  card_type_key      TEXT NOT NULL REFERENCES card_types(key) ON UPDATE CASCADE ON DELETE RESTRICT,
  period_key         TEXT NOT NULL REFERENCES periods(key) ON UPDATE CASCADE ON DELETE RESTRICT,
  -- The full price of the chosen card and period (after its discount)
  amount             NUMERIC(10, 2) NOT NULL CHECK (amount >= 0),
  currency           TEXT NOT NULL DEFAULT 'QAR',
  -- pending_payment | completed | cancelled (by the member) | expired (not paid in time) | failed (payment refused)
  status             TEXT NOT NULL CHECK (status IN ('pending_payment', 'completed', 'cancelled', 'expired', 'failed')),
  -- When the membership it gives starts (renewals while one runs: the day after it ends)
  starts_on          DATE,
  expires_at         TIMESTAMPTZ,
  completed_at       TIMESTAMPTZ,
  payment_reference  TEXT,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- One pending request per member, enforced by the database
CREATE UNIQUE INDEX membership_requests_one_pending ON membership_requests (member_id) WHERE status = 'pending_payment';
CREATE INDEX idx_membership_requests_member ON membership_requests (member_id, created_at DESC);
CREATE TRIGGER membership_requests_set_updated_at BEFORE UPDATE ON membership_requests FOR EACH ROW EXECUTE FUNCTION set_updated_at();
