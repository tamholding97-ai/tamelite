-- Demo data for local development only (members, partners, payments, card requests),
-- so the dashboard overview has numbers to show. Runs only when `members` is empty.
-- Never run against production.

DO $$
DECLARE
  first_names TEXT[] := ARRAY['Sarah','Ahmed','Layla','Omar','Fatima','Khalid','Mona','Yousef','Aisha','Hamad',
                              'Noor','Faisal','Reem','Tariq','Dana','Ibrahim','Huda','Majid','Salma','Ziad'];
  last_names  TEXT[] := ARRAY['Al-Mansouri','Hassan','Khalid','Farouk','Nasser','Ibrahim','Saeed','Karim',
                              'Al-Kuwari','Haddad','Rahman','Al-Sulaiti','Aziz','Qureshi','Al-Marri','Osman'];
BEGIN
  IF EXISTS (SELECT 1 FROM members) THEN
    RAISE NOTICE 'members already has rows; skipping demo data';
    RETURN;
  END IF;

  PERFORM setseed(0.42);

  -- ~1500 members over the last 9 months, more of them recently
  INSERT INTO members (name, email, phone, status, plan, card_activated_at, created_at)
  SELECT
    first_names[1 + (g % array_length(first_names, 1))] || ' ' || last_names[1 + ((g / 7) % array_length(last_names, 1))],
    'member' || g || '@example.com',
    '+974 5' || lpad((g * 7919 % 10000000)::text, 7, '0'),
    s.status,
    CASE WHEN s.status = 'waiting' THEN NULL ELSE s.plan END,
    CASE WHEN s.status = 'waiting' THEN NULL ELSE LEAST(now(), s.created_at + (1 + random() * 14) * interval '1 day') END,
    s.created_at
  FROM generate_series(1, 1500) AS g
  CROSS JOIN LATERAL (
    SELECT
      now() - (power(random(), 1.4) * 270) * interval '1 day' AS created_at,
      CASE WHEN random() < 0.68 THEN 'active' WHEN random() < 0.92 THEN 'waiting' ELSE 'suspended' END AS status,
      CASE WHEN random() < 0.25 THEN 'vip' WHEN random() < 0.55 THEN 'premium' ELSE 'basic' END AS plan
    WHERE g > 0
  ) AS s;

  -- Monthly payment for every month a card has been active
  INSERT INTO payments (member_id, amount, paid_at)
  SELECT m.id,
         CASE m.plan WHEN 'vip' THEN 199 WHEN 'premium' THEN 99 ELSE 49 END,
         month_start
  FROM members m
  CROSS JOIN LATERAL generate_series(m.card_activated_at, now(), interval '1 month') AS month_start
  WHERE m.card_activated_at IS NOT NULL AND m.status = 'active';

  -- Partners
  INSERT INTO partners (name_en, name_ar, status, created_at)
  SELECT 'Partner ' || g, 'شريك ' || g,
         CASE WHEN random() < 0.9 THEN 'active' ELSE 'inactive' END,
         now() - (random() * 270) * interval '1 day'
  FROM generate_series(1, 60) AS g;

  -- Card requests: recent ones from waiting members
  INSERT INTO card_requests (member_id, name, email, phone, card_type, status, requested_at)
  SELECT m.id, m.name, m.email, m.phone,
         (ARRAY['basic','premium','vip'])[1 + floor(random() * 3)::int],
         CASE WHEN random() < 0.6 THEN 'pending' WHEN random() < 0.8 THEN 'approved' ELSE 'rejected' END,
         now() - (random() * 20) * interval '1 day'
  FROM members m
  WHERE m.status = 'waiting'
  ORDER BY m.created_at DESC
  LIMIT 40;

  UPDATE card_requests SET reviewed_at = requested_at + interval '1 day'
  WHERE status <> 'pending';
END
$$;
