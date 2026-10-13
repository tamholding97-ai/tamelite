import { NextResponse } from "next/server";
import { z } from "zod";
import type { Locale } from "@/config/constants";
import { queryOne, queryRows } from "@/lib/db";
import { ok } from "@/lib/response";
import { parseQuery, route } from "@/middleware/route";
import { isoDate, optionalQuery, queryWithDefault, toIso } from "@/utils/validation";
import { daysOf, inPeriod, pick, previousPeriod, qatarDay, toCsv, TZ } from "./report-sql";
import { periodOf } from "./reports.service";

// Offer Use report: offers members used (redeemed) in a period: when (per day, weekday x hour), where
// (partner, branch, popular location), who (card type, members), how (app QR, card QR, code; staff),
// and uses far from the branch. Only completed uses (status redeemed); Qatar time.

// A use this far (metres) from the branch is listed as worth a look
const FAR_METRES = 2000;
const TOP = 20;

const filters = {
  dateFrom: optionalQuery(isoDate),
  dateTo: optionalQuery(isoDate),
  partnerId: optionalQuery(z.string().uuid()),
  branchId: optionalQuery(z.string().uuid()),
  offerId: optionalQuery(z.string().uuid()),
  cardType: optionalQuery(z.string().trim().max(40)),
  source: optionalQuery(z.enum(["app_qr", "card_qr", "code"])),
  staffId: optionalQuery(z.string().uuid()),
};
const summaryQuery = z.object(filters);
const listQuery = z.object({
  ...filters,
  page: queryWithDefault(z.coerce.number().int().min(1), 1),
  pageSize: queryWithDefault(z.coerce.number().int().min(1).max(100), 20),
});
type Filters = z.infer<typeof summaryQuery>;

/** WHERE for the uses matching the filters in the period ($1, $2 = the period). */
function where(f: Filters, from: string, to: string) {
  const values: unknown[] = [from, to];
  const conds = [`r.status = 'redeemed'`, inPeriod("r.redeemed_at", "$1", "$2")];
  const add = (sql: string, v: unknown) => {
    values.push(v);
    conds.push(sql.replace("?", `$${values.length}`));
  };
  if (f.partnerId) add("r.partner_id = ?", f.partnerId);
  if (f.branchId) add("r.branch_id = ?", f.branchId);
  if (f.offerId) add("r.offer_id = ?", f.offerId);
  if (f.cardType) add("r.card_type_key = ?", f.cardType);
  if (f.source) add("r.source = ?", f.source);
  if (f.staffId) add("r.partner_user_id = ?", f.staffId);
  return { sql: conds.join(" AND "), values };
}

const FROM = `offer_redemptions r
  LEFT JOIN partners p ON p.id = r.partner_id
  LEFT JOIN partner_branches b ON b.id = r.branch_id
  LEFT JOIN popular_locations l ON l.id = b.location_id
  LEFT JOIN card_types ct ON ct.key = r.card_type_key
  LEFT JOIN partner_users u ON u.id = r.partner_user_id
  LEFT JOIN offers o ON o.id = r.offer_id`;

interface Group {
  id: string | null;
  name_en: string | null;
  name_ar: string | null;
  extra_en: string | null;
  extra_ar: string | null;
  count: number;
  members: number;
  savings: string;
}

async function summary(f: Filters, locale: Locale) {
  const period = periodOf(f);
  const before = previousPeriod(period);
  const w = where(f, period.from, period.to);
  const wb = where(f, before.from, before.to);
  // One grouping of the uses: [id, name, extra (e.g. the branch's partner)]
  const group = (id: string, nameEn: string, nameAr: string, extraEn = "NULL", extraAr = "NULL", limit = TOP) =>
    queryRows<Group>(
      `SELECT ${id}::text AS id, ${nameEn} AS name_en, ${nameAr} AS name_ar, ${extraEn} AS extra_en, ${extraAr} AS extra_ar,
              count(*)::int AS count, count(DISTINCT r.member_id)::int AS members, COALESCE(sum(r.savings), 0)::text AS savings
       FROM ${FROM} WHERE ${w.sql}
       GROUP BY 1, 2, 3, 4, 5 ORDER BY count DESC, savings DESC LIMIT ${limit}`,
      w.values,
    );
  const [totals, previous, daily, heat, byPartner, byBranch, byLocation, byOffer, byCardType, bySource, byStaff, far] = await Promise.all([
    queryOne<{ count: number; members: number; savings: string }>(
      `SELECT count(*)::int AS count, count(DISTINCT r.member_id)::int AS members, COALESCE(sum(r.savings), 0)::text AS savings FROM ${FROM} WHERE ${w.sql}`,
      w.values,
    ),
    queryOne<{ count: number }>(`SELECT count(*)::int AS count FROM ${FROM} WHERE ${wb.sql}`, wb.values),
    queryRows<{ day: string; count: number; savings: string }>(
      `SELECT to_char(${qatarDay("r.redeemed_at")}, 'YYYY-MM-DD') AS day, count(*)::int AS count, COALESCE(sum(r.savings), 0)::text AS savings
       FROM ${FROM} WHERE ${w.sql} GROUP BY 1`,
      w.values,
    ),
    // Weekday (1 = Monday … 7 = Sunday) x hour, Qatar time
    queryRows<{ dow: number; hour: number; count: number }>(
      `SELECT extract(isodow FROM r.redeemed_at AT TIME ZONE '${TZ}')::int AS dow, extract(hour FROM r.redeemed_at AT TIME ZONE '${TZ}')::int AS hour, count(*)::int AS count
       FROM ${FROM} WHERE ${w.sql} GROUP BY 1, 2`,
      w.values,
    ),
    group("r.partner_id", "p.name_en", "p.name_ar"),
    group("r.branch_id", "b.name_en", "b.name_ar", "p.name_en", "p.name_ar"),
    group("b.location_id", "l.name_en", "l.name_ar", "NULL", "NULL", 100),
    group("r.offer_id", "COALESCE(o.title_en, r.offer_title_en)", "COALESCE(o.title_ar, r.offer_title_ar)", "p.name_en", "p.name_ar"),
    group("r.card_type_key", "ct.name_en", "ct.name_ar", "NULL", "NULL", 100),
    group("r.source", "r.source", "r.source", "NULL", "NULL", 10),
    group("r.partner_user_id", "u.name", "u.name", "p.name_en", "p.name_ar"),
    queryRows<{ id: string; member_id: string; member_name: string; partner_name: string; branch_name: string | null; distance_m: number; redeemed_at: Date }>(
      `SELECT r.id, r.member_id, r.member_name, r.partner_name, r.branch_name, r.distance_m, r.redeemed_at
       FROM ${FROM} WHERE ${w.sql} AND r.distance_m > ${FAR_METRES} ORDER BY r.redeemed_at DESC LIMIT ${TOP}`,
      w.values,
    ),
  ]);
  const byDay = new Map(daily.map((d) => [d.day, d]));
  const present = (g: Group) => ({
    id: g.id,
    name: pick(g.name_en, g.name_ar, locale),
    /** For a branch or an offer: its partner */
    partner: pick(g.extra_en, g.extra_ar, locale),
    count: g.count,
    members: g.members,
    savings: Number(g.savings),
  });
  const count = totals?.count ?? 0;
  return {
    period,
    totals: {
      count,
      members: totals?.members ?? 0,
      savings: Number(totals?.savings ?? 0),
      averageSaving: count ? Number(totals!.savings) / count : 0,
      /** The same length of time just before, for the trend */
      previousCount: previous?.count ?? 0,
    },
    daily: daysOf(period).map((day) => ({ day, count: byDay.get(day)?.count ?? 0, savings: Number(byDay.get(day)?.savings ?? 0) })),
    /** [{ dow: 1 (Mon) … 7 (Sun), hour: 0…23, count }], only the busy ones */
    heatmap: heat,
    byPartner: byPartner.map(present),
    byBranch: byBranch.map(present),
    /** id null: branches not in any popular location */
    byLocation: byLocation.map(present),
    byOffer: byOffer.map(present),
    byCardType: byCardType.map(present),
    /** id: app_qr | card_qr | code */
    bySource: bySource.map(present),
    /** Staff who scanned (id null: used with a code, no scan) */
    byStaff: byStaff.map(present),
    farMetres: FAR_METRES,
    far: far.map((r) => ({ id: r.id, member: { id: r.member_id, name: r.member_name }, partner: r.partner_name, branch: r.branch_name, distanceM: r.distance_m, at: toIso(r.redeemed_at) })),
  };
}

interface UseRow {
  id: string;
  redeemed_at: Date;
  member_id: string;
  member_name: string;
  card_number: string | null;
  card_type_key: string | null;
  card_type_en: string | null;
  card_type_ar: string | null;
  offer_id: string;
  offer_en: string;
  offer_ar: string;
  partner_id: string;
  partner_name: string;
  branch_id: string | null;
  branch_name: string | null;
  location_en: string | null;
  location_ar: string | null;
  source: string;
  staff: string | null;
  original_price: string | null;
  offer_price: string | null;
  savings: string | null;
  distance_m: number | null;
}

const listSql = (w: ReturnType<typeof where>, tail: string) =>
  queryRows<UseRow>(
    `SELECT r.id, r.redeemed_at, r.member_id, r.member_name, r.card_number, r.card_type_key, ct.name_en AS card_type_en, ct.name_ar AS card_type_ar,
            r.offer_id, r.offer_title_en AS offer_en, r.offer_title_ar AS offer_ar, r.partner_id, r.partner_name, r.branch_id, r.branch_name,
            l.name_en AS location_en, l.name_ar AS location_ar, r.source, u.name AS staff,
            r.original_price::text, r.offer_price::text, r.savings::text, r.distance_m
     FROM ${FROM} WHERE ${w.sql} ORDER BY r.redeemed_at DESC, r.id ${tail}`,
    w.values,
  );

const presentUse = (r: UseRow, locale: Locale) => ({
  id: r.id,
  at: toIso(r.redeemed_at),
  member: { id: r.member_id, name: r.member_name, cardNumber: r.card_number },
  cardType: r.card_type_key ? { key: r.card_type_key, name: pick(r.card_type_en, r.card_type_ar, locale) ?? r.card_type_key } : null,
  offer: { id: r.offer_id, title: pick(r.offer_en, r.offer_ar, locale) },
  partner: { id: r.partner_id, name: r.partner_name },
  branch: r.branch_id ? { id: r.branch_id, name: r.branch_name } : null,
  location: pick(r.location_en, r.location_ar, locale),
  source: r.source,
  staff: r.staff,
  originalPrice: r.original_price === null ? null : Number(r.original_price),
  offerPrice: r.offer_price === null ? null : Number(r.offer_price),
  savings: r.savings === null ? null : Number(r.savings),
  distanceM: r.distance_m,
});

// GET /api/v1/reports/offer-use?dateFrom&dateTo&partnerId&branchId&offerId&cardType&source&staffId
//   -> { period, totals, daily, heatmap, byPartner, byBranch, byLocation, byOffer, byCardType, bySource, byStaff, far }
export const offerUse = route(async ({ req, locale }) => ok(await summary(parseQuery(req, summaryQuery), locale)), { permission: "reports.view" });

// GET /api/v1/reports/offer-use/list?(same filters)&page&pageSize -> { items, total, page, pageSize }: newest first
export const offerUseList = route(
  async ({ req, locale }) => {
    const q = parseQuery(req, listQuery);
    const period = periodOf(q);
    const w = where(q, period.from, period.to);
    const [rows, total] = await Promise.all([
      listSql(w, `LIMIT ${q.pageSize} OFFSET ${(q.page - 1) * q.pageSize}`),
      queryOne<{ n: number }>(`SELECT count(*)::int AS n FROM ${FROM} WHERE ${w.sql}`, w.values),
    ]);
    return ok({ items: rows.map((r) => presentUse(r, locale)), total: total?.n ?? 0, page: q.page, pageSize: q.pageSize });
  },
  { permission: "reports.view" },
);

// GET /api/v1/reports/offer-use/export?(same filters) -> CSV of every use (up to 50,000)
export const offerUseExport = route(
  async ({ req, locale }) => {
    const q = parseQuery(req, summaryQuery);
    const period = periodOf(q);
    const rows = (await listSql(where(q, period.from, period.to), "LIMIT 50000")).map((r) => presentUse(r, locale));
    const csv = toCsv(
      ["Date (Qatar)", "Member", "Card number", "Card type", "Offer", "Partner", "Branch", "Location", "How", "Staff", "Original price", "Paid", "Saved", "Distance (m)"],
      rows.map((r) => [
        r.at ? new Date(r.at).toLocaleString("en-GB", { timeZone: TZ }) : "",
        r.member.name,
        r.member.cardNumber,
        r.cardType?.name,
        r.offer.title,
        r.partner.name,
        r.branch?.name,
        r.location,
        r.source,
        r.staff,
        r.originalPrice,
        r.offerPrice,
        r.savings,
        r.distanceM,
      ]),
    );
    return new NextResponse(csv, {
      headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="offer-use-${period.from}-to-${period.to}.csv"` },
    });
  },
  { permission: "reports.view" },
);
