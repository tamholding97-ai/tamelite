DROP INDEX IF EXISTS idx_members_plan;
ALTER TABLE card_requests DROP CONSTRAINT IF EXISTS card_requests_card_type_fkey;
ALTER TABLE members DROP CONSTRAINT IF EXISTS members_plan_fkey;
DROP TABLE IF EXISTS card_types;

-- Restore the original fixed list (NOT VALID: rows using newer types are left alone)
ALTER TABLE members
  ADD CONSTRAINT members_plan_check CHECK (plan IN ('basic', 'premium', 'vip')) NOT VALID;
ALTER TABLE card_requests
  ADD CONSTRAINT card_requests_card_type_check CHECK (card_type IN ('basic', 'premium', 'vip')) NOT VALID;
