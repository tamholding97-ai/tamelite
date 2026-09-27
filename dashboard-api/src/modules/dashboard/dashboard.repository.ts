import { queryOne, queryRows } from "@/lib/db";

// All figures are computed in the database, by calendar month in the server's time zone.

export function findMemberStats() {
  return queryOne<{
    total: number;
    before_month: number;
    joined_this_month: number;
    active: number;
    waiting: number;
    cards_activated: number;
    activated_this_month: number;
  }>(`
    SELECT
      count(*)::int                                                                   AS total,
      count(*) FILTER (WHERE created_at < date_trunc('month', now()))::int            AS before_month,
      count(*) FILTER (WHERE created_at >= date_trunc('month', now()))::int           AS joined_this_month,
      count(*) FILTER (WHERE status = 'active')::int                                  AS active,
      count(*) FILTER (WHERE status = 'waiting')::int                                 AS waiting,
      count(*) FILTER (WHERE card_activated_at IS NOT NULL)::int                      AS cards_activated,
      count(*) FILTER (WHERE card_activated_at >= date_trunc('month', now()))::int    AS activated_this_month
    FROM members
    WHERE status NOT IN ('deactivated', 'deleted')`);
}

export function findPartnerStats() {
  return queryOne<{ active: number; added_this_month: number }>(`
    SELECT
      count(*) FILTER (WHERE status = 'active')::int                                            AS active,
      count(*) FILTER (WHERE status = 'active' AND created_at >= date_trunc('month', now()))::int AS added_this_month
    FROM partners`);
}

export function findRevenueStats() {
  return queryOne<{ this_month: string; last_month: string }>(`
    SELECT
      COALESCE(sum(amount) FILTER (WHERE paid_at >= date_trunc('month', now())), 0)::text AS this_month,
      COALESCE(sum(amount) FILTER (WHERE paid_at >= date_trunc('month', now()) - interval '1 month'
                                     AND paid_at <  date_trunc('month', now())), 0)::text AS last_month
    FROM payments
    WHERE status = 'paid'`);
}

/** Cumulative members and monthly revenue for the last `months` months, oldest first. */
export function findGrowth(months: number) {
  return queryRows<{ month: string; users: number; revenue: string }>(
    `
    WITH months AS (
      SELECT generate_series(
        date_trunc('month', now()) - make_interval(months => $1::int - 1),
        date_trunc('month', now()),
        interval '1 month'
      ) AS month_start
    )
    SELECT to_char(m.month_start, 'YYYY-MM') AS month,
           (SELECT count(*)::int FROM members mb
             WHERE mb.created_at < m.month_start + interval '1 month' AND mb.status NOT IN ('deactivated', 'deleted')) AS users,
           (SELECT COALESCE(sum(p.amount), 0)::text FROM payments p
             WHERE p.status = 'paid' AND p.paid_at >= m.month_start AND p.paid_at < m.month_start + interval '1 month') AS revenue
    FROM months m
    ORDER BY m.month_start`,
    [months],
  );
}

/** Active members per card type; inactive types only if someone still holds them. Highest tier first. */
export function findSubscriptionCounts() {
  return queryRows<{ key: string; name_en: string; name_ar: string; count: number }>(`
    SELECT ct.key, ct.name_en, ct.name_ar, count(m.id)::int AS count
    FROM card_types ct
    LEFT JOIN members m ON m.plan = ct.key AND m.status = 'active'
    GROUP BY ct.id
    HAVING ct.is_active OR count(m.id) > 0
    ORDER BY ct.sort_order DESC, ct.name_en`);
}

export async function countPendingCardRequests() {
  const row = await queryOne<{ count: number }>(`SELECT count(*)::int AS count FROM card_requests WHERE status = 'pending'`);
  return row?.count ?? 0;
}
