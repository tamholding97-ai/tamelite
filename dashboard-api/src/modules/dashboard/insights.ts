import type { Locale } from "@/config/constants";
import { queryOne, queryRows } from "@/lib/db";
import { ok } from "@/lib/response";
import { route } from "@/middleware/route";

// The Overview's member insights (members.view): is the app used and growing, what's popular this
// week, and alerts worth a look (possible misuse). Server time, worked out when asked.

// A member counts as active on a day when they did anything: opened something, searched, signed in,
// had the app open, or used an offer
const ACTIVITY = `
  SELECT member_id, occurred_at AS at FROM member_usage_events
  UNION ALL SELECT member_id, searched_at FROM member_recent_searches
  UNION ALL SELECT member_id, created_at FROM member_sign_ins WHERE success AND member_id IS NOT NULL
  UNION ALL SELECT member_id, last_reported_at FROM member_app_sessions
  UNION ALL SELECT member_id, redeemed_at FROM offer_redemptions WHERE redeemed_at IS NOT NULL`;

// What's looked at as unusual
const ALERT_RULES = {
  // The same QR used at two different branches within this many minutes
  qrMinutes: 15,
  // Failed sign-ins on one account in the last 24 hours
  failedSignIns: 5,
  // Offers used by one member in one day
  redemptionsPerDay: 5,
};

const pick = (en: string | null, ar: string | null, locale: Locale) => (locale === "ar" ? ar || en : en);

async function insights(locale: Locale) {
  const [active, daily, members, redemptions, topCategories, topPartners, topSearches, alerts] = await Promise.all([
    queryOne<{ today: number; week: number; month: number }>(
      `SELECT count(DISTINCT member_id) FILTER (WHERE at >= CURRENT_DATE)::int AS today,
              count(DISTINCT member_id) FILTER (WHERE at >= CURRENT_DATE - 6)::int AS week,
              count(DISTINCT member_id)::int AS month
       FROM (${ACTIVITY}) a WHERE at >= CURRENT_DATE - 29`,
    ),
    // One pass over each source for the whole month, grouped by day (every day listed, 0 when quiet)
    queryRows<{ day: string; active: number; redemptions: number; savings: string }>(
      `WITH days AS (SELECT generate_series(CURRENT_DATE - 29, CURRENT_DATE, interval '1 day')::date AS day),
            act AS (SELECT at::date AS day, count(DISTINCT member_id)::int AS n FROM (${ACTIVITY}) a WHERE at >= CURRENT_DATE - 29 GROUP BY 1),
            red AS (SELECT redeemed_at::date AS day, count(*)::int AS n, sum(savings) AS saved FROM offer_redemptions
                    WHERE status = 'redeemed' AND redeemed_at >= CURRENT_DATE - 29 GROUP BY 1)
       SELECT to_char(days.day, 'YYYY-MM-DD') AS day, COALESCE(act.n, 0) AS active, COALESCE(red.n, 0) AS redemptions,
              COALESCE(red.saved, 0)::text AS savings
       FROM days LEFT JOIN act ON act.day = days.day LEFT JOIN red ON red.day = days.day ORDER BY days.day`,
    ),
    queryOne<{ joined: number; renewed: number; ended: number }>(
      `SELECT (SELECT count(*)::int FROM members WHERE created_at >= CURRENT_DATE - 29 AND status <> 'deleted') AS joined,
              (SELECT count(*)::int FROM membership_periods mp WHERE mp.created_at >= CURRENT_DATE - 29
                 AND EXISTS (SELECT 1 FROM membership_periods older WHERE older.member_id = mp.member_id AND older.created_at < mp.created_at)) AS renewed,
              (SELECT count(*)::int FROM members WHERE membership_end >= CURRENT_DATE - 30 AND membership_end < CURRENT_DATE AND status = 'expired') AS ended`,
    ),
    queryOne<{ count: number; savings: string; members: number }>(
      `SELECT count(*)::int AS count, COALESCE(sum(savings), 0)::text AS savings, count(DISTINCT member_id)::int AS members
       FROM offer_redemptions WHERE status = 'redeemed' AND redeemed_at >= CURRENT_DATE - 29`,
    ),
    queryRows<{ id: string; name_en: string; name_ar: string; opens: number }>(
      `SELECT c.id, c.name_en, c.name_ar, count(*)::int AS opens FROM member_usage_events e JOIN categories c ON c.id = e.category_id
       WHERE e.kind = 'category' AND e.occurred_at >= CURRENT_DATE - 6 GROUP BY c.id ORDER BY opens DESC LIMIT 5`,
    ),
    queryRows<{ id: string; name_en: string; name_ar: string; opens: number }>(
      `SELECT p.id, p.name_en, p.name_ar, count(*)::int AS opens FROM member_usage_events e JOIN partners p ON p.id = e.partner_id
       WHERE e.kind IN ('partner', 'branch', 'offer') AND e.occurred_at >= CURRENT_DATE - 6 GROUP BY p.id ORDER BY opens DESC LIMIT 5`,
    ),
    queryRows<{ query: string; searches: number; results: number }>(
      `SELECT (array_agg(query ORDER BY searched_at DESC))[1] AS query, sum(search_count)::int AS searches, max(result_count)::int AS results
       FROM member_recent_searches WHERE searched_at >= CURRENT_DATE - 6 GROUP BY query_key ORDER BY searches DESC LIMIT 5`,
    ),
    findAlerts(),
  ]);
  return {
    /** Members active today, in the last 7 days and in the last 30 days */
    active: { today: active?.today ?? 0, week: active?.week ?? 0, month: active?.month ?? 0 },
    /** The last 30 days, oldest first: active members, offers used and what members saved */
    daily: daily.map((d) => ({ day: d.day, active: d.active, redemptions: d.redemptions, savings: Number(d.savings) })),
    /** The last 30 days: members who joined, memberships renewed, memberships that ended */
    members: { joined: members?.joined ?? 0, renewed: members?.renewed ?? 0, ended: members?.ended ?? 0 },
    redemptions: { count: redemptions?.count ?? 0, savings: Number(redemptions?.savings ?? 0), members: redemptions?.members ?? 0 },
    /** The last 7 days */
    top: {
      categories: topCategories.map((c) => ({ id: c.id, name: pick(c.name_en, c.name_ar, locale), opens: c.opens })),
      partners: topPartners.map((p) => ({ id: p.id, name: pick(p.name_en, p.name_ar, locale), opens: p.opens })),
      searches: topSearches.map((s) => ({ query: s.query, searches: s.searches, results: s.results })),
    },
    alerts,
    alertRules: ALERT_RULES,
  };
}

/**
 * Possible misuse, the last 7 days, newest first: a QR used at two branches too close in time (shared
 * or copied card), many failed sign-ins on one account (someone guessing), many offers used by one
 * member in a day. Worth a look, not proof.
 */
async function findAlerts() {
  const [qr, signIns, redemptions] = await Promise.all([
    queryRows<{ member_id: string; name: string; at: Date; first_branch: string | null; second_branch: string | null; minutes: number }>(
      `SELECT DISTINCT ON (a.member_qr_id) a.member_id, m.name, b2.scanned_at AS at, ba.name_en AS first_branch, bb.name_en AS second_branch,
              round(extract(epoch FROM b2.scanned_at - a.scanned_at) / 60)::int AS minutes
       FROM qr_scans a
       JOIN qr_scans b2 ON b2.member_qr_id = a.member_qr_id AND b2.branch_id <> a.branch_id AND b2.result = 'ok'
            AND b2.scanned_at > a.scanned_at AND b2.scanned_at < a.scanned_at + make_interval(mins => ${ALERT_RULES.qrMinutes})
       JOIN members m ON m.id = a.member_id
       LEFT JOIN partner_branches ba ON ba.id = a.branch_id LEFT JOIN partner_branches bb ON bb.id = b2.branch_id
       WHERE a.result = 'ok' AND a.member_qr_id IS NOT NULL AND a.scanned_at >= now() - interval '7 days'
       ORDER BY a.member_qr_id, b2.scanned_at DESC`,
    ),
    queryRows<{ member_id: string | null; name: string | null; account: string; failures: number; at: Date }>(
      `SELECT s.member_id, m.name, COALESCE(m.email, m.phone, s.email_attempted, s.phone_attempted, '') AS account, count(*)::int AS failures, max(s.created_at) AS at
       FROM member_sign_ins s LEFT JOIN members m ON m.id = s.member_id
       WHERE NOT s.success AND s.created_at >= now() - interval '24 hours'
       GROUP BY s.member_id, m.name, COALESCE(m.email, m.phone, s.email_attempted, s.phone_attempted, '')
       HAVING count(*) >= ${ALERT_RULES.failedSignIns}`,
    ),
    queryRows<{ member_id: string; name: string; day: string; count: number; at: Date }>(
      `SELECT r.member_id, m.name, to_char(r.redeemed_at::date, 'YYYY-MM-DD') AS day, count(*)::int AS count, max(r.redeemed_at) AS at
       FROM offer_redemptions r JOIN members m ON m.id = r.member_id
       WHERE r.status = 'redeemed' AND r.redeemed_at >= now() - interval '7 days'
       GROUP BY r.member_id, m.name, r.redeemed_at::date HAVING count(*) >= ${ALERT_RULES.redemptionsPerDay}`,
    ),
  ]);
  const iso = (v: Date) => v.toISOString();
  return [
    ...qr.map((a) => ({
      kind: "qrTwoBranches" as const,
      member: { id: a.member_id, name: a.name },
      at: iso(a.at),
      detail: { first: a.first_branch, second: a.second_branch, minutes: a.minutes },
    })),
    ...signIns.map((a) => ({
      kind: "failedSignIns" as const,
      member: a.member_id ? { id: a.member_id, name: a.name ?? "" } : null,
      at: iso(a.at),
      detail: { account: a.account, failures: a.failures },
    })),
    ...redemptions.map((a) => ({
      kind: "manyRedemptions" as const,
      member: { id: a.member_id, name: a.name },
      at: iso(a.at),
      detail: { day: a.day, count: a.count },
    })),
  ].sort((x, y) => y.at.localeCompare(x.at));
}

// GET /api/v1/dashboard/insights -> { active, daily, members, redemptions, top, alerts, alertRules }
export const get = route(async ({ locale }) => ok(await insights(locale)), { permission: "members.view" });
