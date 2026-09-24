-- One email and one mobile number per member, whether they signed up in the app or were added
-- by an admin. Phones compare on digits and "+" only, so "+974 5555 1234" = "+97455551234".
CREATE UNIQUE INDEX members_phone_unique
  ON members (regexp_replace(phone, '[^0-9+]', '', 'g'))
  WHERE phone IS NOT NULL AND phone <> '';

-- Only one pending card request per email / phone. Older duplicates (possible before this
-- rule) are closed so the indexes can be created; the newest one stays pending.
UPDATE card_requests cr
SET status = 'rejected', reviewed_at = now(),
    note = concat_ws(E'\n', cr.note, 'Closed automatically: duplicate pending request')
WHERE cr.status = 'pending'
  AND EXISTS (
    SELECT 1 FROM card_requests newer
    WHERE newer.status = 'pending'
      AND (newer.requested_at, newer.id) > (cr.requested_at, cr.id)
      AND (lower(newer.email) = lower(cr.email)
           OR regexp_replace(newer.phone, '[^0-9+]', '', 'g') = regexp_replace(cr.phone, '[^0-9+]', '', 'g'))
  );

CREATE UNIQUE INDEX card_requests_pending_email_unique
  ON card_requests (lower(email)) WHERE status = 'pending';
CREATE UNIQUE INDEX card_requests_pending_phone_unique
  ON card_requests (regexp_replace(phone, '[^0-9+]', '', 'g'))
  WHERE status = 'pending' AND phone IS NOT NULL AND phone <> '';
