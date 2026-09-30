-- Branches: several phone numbers, and opening hours for each day of the week.
--
-- phones: up to 5 numbers, in order (the first is the main one). The old single `phone` becomes the
-- first; the column is kept (never removed) but no longer used.
ALTER TABLE partner_branches ADD COLUMN phones TEXT[] NOT NULL DEFAULT '{}' CHECK (cardinality(phones) <= 5);
UPDATE partner_branches SET phones = ARRAY[phone] WHERE phone IS NOT NULL AND btrim(phone) <> '';
COMMENT ON COLUMN partner_branches.phone IS 'Not used since 047: see phones';

-- opening_hours: NULL = not set yet. Otherwise 7 days, Monday (1) to Sunday (7), each with its time
-- ranges ("HH:MM"; no ranges = closed that day). A range that closes before it opens runs past
-- midnight (18:00-02:00); 00:00-24:00 is open all day. Checked by the Dashboard API.
--   [{ "day": 1, "slots": [{ "opens": "09:00", "closes": "22:00" }] }, ..., { "day": 7, "slots": [] }]
ALTER TABLE partner_branches ADD COLUMN opening_hours JSONB CHECK (opening_hours IS NULL OR jsonb_typeof(opening_hours) = 'array');
