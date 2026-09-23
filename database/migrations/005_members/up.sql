-- App members (Flutter app users). Written mainly by the Mobile API; the dashboard reads them.
CREATE TABLE members (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name               TEXT NOT NULL,
  email              TEXT NOT NULL,
  phone              TEXT,
  status             TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'active', 'suspended')),
  plan               TEXT CHECK (plan IN ('basic', 'premium', 'vip')),
  card_activated_at  TIMESTAMPTZ,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX members_email_unique ON members (lower(email));
CREATE INDEX idx_members_status ON members (status);
CREATE INDEX idx_members_created_at ON members (created_at);
CREATE INDEX idx_members_card_activated_at ON members (card_activated_at);

CREATE TRIGGER members_set_updated_at BEFORE UPDATE ON members
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
