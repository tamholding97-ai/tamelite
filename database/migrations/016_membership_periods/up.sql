-- Membership periods, card numbers, expiry and renewal reminders.
-- Dates are calendar days in the database's time zone; a period's end date is its last valid day.

-- 1. Current membership on the member ------------------------------------------------------------
ALTER TABLE members
  ADD COLUMN membership_period TEXT CHECK (membership_period IN ('1_month', '3_months', '1_year', 'lifetime')),
  ADD COLUMN membership_start  DATE,
  ADD COLUMN membership_end    DATE,   -- NULL for lifetime
  ADD COLUMN card_number       TEXT UNIQUE,
  ADD CONSTRAINT members_membership_dates CHECK (
    membership_period IS NULL
    OR (membership_start IS NOT NULL
        AND (membership_period = 'lifetime') = (membership_end IS NULL)
        AND (membership_end IS NULL OR membership_end >= membership_start)));

CREATE INDEX idx_members_membership_end ON members (membership_end) WHERE membership_end IS NOT NULL;

-- Memberships that ran out are "expired": not usable, but kept, listed and renewable.
-- (Unlike "deactivated", their email and mobile number stay reserved for them.)
ALTER TABLE members DROP CONSTRAINT members_status_check;
ALTER TABLE members ADD CONSTRAINT members_status_check
  CHECK (status IN ('waiting', 'active', 'suspended', 'expired', 'deactivated'));

-- 2. The period chosen when a card request is added --------------------------------------------
ALTER TABLE card_requests
  ADD COLUMN membership_period TEXT CHECK (membership_period IN ('1_month', '3_months', '1_year', 'lifetime'));

-- 3. Every period a member has had (approval, renewals). Never deleted. ------------------------
CREATE TABLE membership_periods (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id    UUID NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
  period       TEXT NOT NULL CHECK (period IN ('1_month', '3_months', '1_year', 'lifetime')),
  start_date   DATE NOT NULL,
  end_date     DATE,
  card_type    TEXT REFERENCES card_types(key) ON UPDATE CASCADE ON DELETE RESTRICT,
  source       TEXT NOT NULL CHECK (source IN ('approval', 'renewal')),
  card_request_id UUID REFERENCES card_requests(id) ON DELETE SET NULL,
  created_by   UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_membership_periods_member ON membership_periods (member_id, start_date);

-- 4. Renewal reminders: one row per member, kind and period end, so each is sent once ----------
CREATE TABLE membership_notifications (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id   UUID NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
  kind        TEXT NOT NULL CHECK (kind IN ('renewal_15_days', 'renewal_last_day')),
  period_end  DATE NOT NULL,
  status      TEXT NOT NULL CHECK (status IN ('sending', 'sent', 'failed')),
  attempts    INT NOT NULL DEFAULT 1,
  error       TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  sent_at     TIMESTAMPTZ,
  UNIQUE (member_id, kind, period_end)
);

-- 5. Card numbers: "TE" + 8-digit sequence + Luhn check digit, e.g. TE000000012 ----------------
CREATE SEQUENCE member_card_number_seq;

CREATE FUNCTION next_card_number() RETURNS TEXT
LANGUAGE plpgsql AS $$
DECLARE
  digits TEXT := lpad(nextval('member_card_number_seq')::text, 8, '0');
  total  INT := 0;
  d      INT;
  i      INT;
BEGIN
  -- Luhn: from the right, double every second digit (the check digit will sit to the right)
  FOR i IN 1..length(digits) LOOP
    d := substr(digits, length(digits) - i + 1, 1)::int;
    IF i % 2 = 1 THEN
      d := d * 2;
      IF d > 9 THEN d := d - 9; END IF;
    END IF;
    total := total + d;
  END LOOP;
  RETURN 'TE' || digits || ((10 - total % 10) % 10)::text;
END $$;

-- Members who already have a card get a number, oldest card first
UPDATE members m SET card_number = next_card_number()
FROM (
  SELECT id FROM members WHERE plan IS NOT NULL ORDER BY COALESCE(card_activated_at, created_at), id
) ordered
WHERE m.id = ordered.id;
