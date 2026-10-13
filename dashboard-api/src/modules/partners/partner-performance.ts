import type { Locale } from "@/config/constants";
import { queryOne, queryRows } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { ok } from "@/lib/response";
import { route } from "@/middleware/route";
import { isUuid } from "@/utils/validation";

// How a partner is doing, to show them (and to spot weak offers): per month, how often members opened
// the partner, its branches and offers in the app, how often its offers were used and what members
// saved; and each offer's views and uses. Server time; the last 6 months, this one included.

const MONTHS = 6;

interface MonthRow {
  month: string;
  views: number;
  redemptions: number;
  members: number;
  savings: string;
}

interface OfferRow {
  id: string;
  title_en: string;
  title_ar: string;
  is_active: boolean;
  views: number;
  redemptions: number;
  savings: string;
}

async function partnerPerformance(partnerId: string, locale: Locale) {
  if (!isUuid(partnerId) || !(await queryOne(`SELECT 1 FROM partners WHERE id = $1`, [partnerId]))) {
    throw new AppError("PARTNER_NOT_FOUND", "Partner not found");
  }
  const [months, offers] = await Promise.all([
    queryRows<MonthRow>(
      `WITH months AS (
         SELECT generate_series(date_trunc('month', now()) - interval '${MONTHS - 1} months', date_trunc('month', now()), interval '1 month') AS m
       )
       SELECT to_char(months.m, 'YYYY-MM') AS month,
              (SELECT count(*)::int FROM member_usage_events e
                WHERE e.partner_id = $1 AND e.kind IN ('partner', 'branch', 'offer') AND e.occurred_at >= months.m AND e.occurred_at < months.m + interval '1 month') AS views,
              count(r.id)::int AS redemptions, count(DISTINCT r.member_id)::int AS members, COALESCE(sum(r.savings), 0)::text AS savings
       FROM months
       LEFT JOIN offer_redemptions r ON r.partner_id = $1 AND r.status = 'redeemed' AND r.redeemed_at >= months.m AND r.redeemed_at < months.m + interval '1 month'
       GROUP BY months.m ORDER BY months.m`,
      [partnerId],
    ),
    queryRows<OfferRow>(
      `SELECT o.id, o.title_en, o.title_ar, o.status = 'active' AS is_active,
              (SELECT count(*)::int FROM member_usage_events e WHERE e.offer_id = o.id AND e.kind = 'offer') AS views,
              (SELECT count(*)::int FROM offer_redemptions r WHERE r.offer_id = o.id AND r.status = 'redeemed') AS redemptions,
              (SELECT COALESCE(sum(r.savings), 0)::text FROM offer_redemptions r WHERE r.offer_id = o.id AND r.status = 'redeemed') AS savings
       FROM offers o WHERE o.partner_id = $1
       ORDER BY redemptions DESC, views DESC, lower(o.title_en)`,
      [partnerId],
    ),
  ]);
  const sum = (key: "views" | "redemptions") => months.reduce((n, m) => n + m[key], 0);
  return {
    /** Oldest first: { month: "2026-05", views, redemptions, members, savings } */
    months: months.map((m) => ({ month: m.month, views: m.views, redemptions: m.redemptions, members: m.members, savings: Number(m.savings) })),
    totals: { views: sum("views"), redemptions: sum("redemptions"), savings: months.reduce((n, m) => n + Number(m.savings), 0) },
    /** All its offers (any status), most used first: views and uses since they were added */
    offers: offers.map((o) => ({
      id: o.id,
      title: locale === "ar" ? o.title_ar || o.title_en : o.title_en,
      isActive: o.is_active,
      views: o.views,
      redemptions: o.redemptions,
      savings: Number(o.savings),
    })),
  };
}

// GET /api/v1/partners/:id/performance -> { months: [{ month, views, redemptions, members, savings }], totals, offers }
export const performance = route<{ id: string }>(async ({ params, locale }) => ok(await partnerPerformance(params.id, locale)), {
  permission: "partners.manage",
});
