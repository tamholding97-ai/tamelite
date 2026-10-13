import { z } from "zod";
import type { Locale } from "@/config/constants";
import { queryOne, queryRows } from "@/lib/db";
import { ok } from "@/lib/response";
import { parseQuery, route } from "@/middleware/route";
import { isoDate, likePattern, optionalQuery, queryWithDefault, toIso } from "@/utils/validation";
import { inPeriod, pick } from "./report-sql";
import { periodOf } from "./reports.service";

// App Usage report, beyond categories: per partner, branch and offer, how often members opened it in
// the app, how many members, how often it was used (redeemed), conversion and savings; and per member,
// everything they did. For a period (Qatar time); paginated, searchable, sortable.

const SORTS = ["opens", "viewers", "uses", "conversion", "savings", "last", "name"] as const;
const query = z.object({
  dateFrom: optionalQuery(isoDate),
  dateTo: optionalQuery(isoDate),
  search: optionalQuery(z.string().trim().max(100)),
  page: queryWithDefault(z.coerce.number().int().min(1), 1),
  pageSize: queryWithDefault(z.coerce.number().int().min(1).max(100), 20),
  sortBy: queryWithDefault(z.enum(SORTS), "opens"),
  sortDir: queryWithDefault(z.enum(["asc", "desc"]), "desc"),
});
type Query = z.infer<typeof query>;
const MEMBER_SORTS = ["opens", "categoryOpens", "placeOpens", "searches", "uses", "savings", "last", "name"] as const;
const memberQuery = query.extend({ sortBy: queryWithDefault(z.enum(MEMBER_SORTS), "opens") });
type MemberQuery = z.infer<typeof memberQuery>;

interface Entity {
  /** The things listed: FROM ... AS x, with x.id and the name columns */
  base: string;
  nameEn: string;
  nameAr: string;
  /** Shown under the name (a branch's / an offer's partner, a branch's location) */
  extraEn: string;
  extraAr: string;
  /** The opens: member_usage_events e, grouped by this id */
  opensId: string;
  opensKinds: string;
  /** The uses: offer_redemptions r, grouped by this id */
  usesId: string;
  /** Searched on these columns */
  searchCols: string[];
}

const ENTITIES: Record<"partners" | "branches" | "offers", Entity> = {
  // A partner's opens: the partner, its branches and its offers
  partners: {
    base: `partners x`,
    nameEn: "x.name_en",
    nameAr: "x.name_ar",
    extraEn: "NULL",
    extraAr: "NULL",
    opensId: "e.partner_id",
    opensKinds: `'partner', 'branch', 'offer'`,
    usesId: "r.partner_id",
    searchCols: ["x.name_en", "x.name_ar"],
  },
  branches: {
    base: `partner_branches x JOIN partners xp ON xp.id = x.partner_id LEFT JOIN popular_locations xl ON xl.id = x.location_id`,
    nameEn: "x.name_en",
    nameAr: "x.name_ar",
    extraEn: "xp.name_en || COALESCE(' · ' || xl.name_en, '')",
    extraAr: "xp.name_ar || COALESCE(' · ' || xl.name_ar, '')",
    opensId: "e.branch_id",
    opensKinds: `'branch'`,
    usesId: "r.branch_id",
    searchCols: ["x.name_en", "x.name_ar", "xp.name_en", "xp.name_ar"],
  },
  offers: {
    base: `offers x JOIN partners xp ON xp.id = x.partner_id`,
    nameEn: "x.title_en",
    nameAr: "x.title_ar",
    extraEn: "xp.name_en",
    extraAr: "xp.name_ar",
    opensId: "e.offer_id",
    opensKinds: `'offer'`,
    usesId: "r.offer_id",
    searchCols: ["x.title_en", "x.title_ar", "xp.name_en", "xp.name_ar"],
  },
};

const ORDER: Record<Query["sortBy"], string> = {
  opens: "opens",
  viewers: "viewers",
  uses: "uses",
  conversion: "conversion",
  savings: "savings",
  last: "last_at",
  name: "lower(name_en)",
};

interface Row {
  id: string;
  name_en: string;
  name_ar: string;
  extra_en: string | null;
  extra_ar: string | null;
  partner_id: string | null;
  opens: number;
  viewers: number;
  uses: number;
  users: number;
  savings: string;
  conversion: number | null;
  last_at: Date | null;
}

async function entityUsage(kind: keyof typeof ENTITIES, q: Query, locale: Locale) {
  const ent = ENTITIES[kind];
  const period = periodOf(q);
  const values: unknown[] = [period.from, period.to];
  let search = "";
  if (q.search) {
    values.push(likePattern(q.search));
    search = `AND (${ent.searchCols.map((c) => `${c} ILIKE $${values.length}`).join(" OR ")})`;
  }
  const sql = `
    WITH opens AS (
      SELECT ${ent.opensId} AS id, count(*)::int AS n, count(DISTINCT e.member_id)::int AS m, max(e.occurred_at) AS last_at
      FROM member_usage_events e WHERE e.kind IN (${ent.opensKinds}) AND ${ent.opensId} IS NOT NULL AND ${inPeriod("e.occurred_at", "$1", "$2")}
      GROUP BY 1),
    uses AS (
      SELECT ${ent.usesId} AS id, count(*)::int AS n, count(DISTINCT r.member_id)::int AS m, sum(r.savings) AS s, max(r.redeemed_at) AS last_at
      FROM offer_redemptions r WHERE r.status = 'redeemed' AND ${ent.usesId} IS NOT NULL AND ${inPeriod("r.redeemed_at", "$1", "$2")}
      GROUP BY 1),
    rows AS (
      SELECT x.id, ${ent.nameEn} AS name_en, ${ent.nameAr} AS name_ar, ${ent.extraEn} AS extra_en, ${ent.extraAr} AS extra_ar,
             ${kind === "partners" ? "x.id" : "x.partner_id"} AS partner_id,
             COALESCE(opens.n, 0) AS opens, COALESCE(opens.m, 0) AS viewers, COALESCE(uses.n, 0) AS uses, COALESCE(uses.m, 0) AS users,
             COALESCE(uses.s, 0)::text AS savings,
             CASE WHEN COALESCE(opens.n, 0) > 0 THEN COALESCE(uses.n, 0)::float / opens.n END AS conversion,
             GREATEST(opens.last_at, uses.last_at) AS last_at
      FROM ${ent.base} LEFT JOIN opens ON opens.id = x.id LEFT JOIN uses ON uses.id = x.id
      WHERE (opens.id IS NOT NULL OR uses.id IS NOT NULL) ${search})`;
  const dir = q.sortDir === "asc" ? "ASC" : "DESC";
  const [rows, total] = await Promise.all([
    queryRows<Row>(`${sql} SELECT * FROM rows ORDER BY ${ORDER[q.sortBy]} ${dir} NULLS LAST, lower(name_en), id LIMIT ${q.pageSize} OFFSET ${(q.page - 1) * q.pageSize}`, values),
    queryOne<{ n: number }>(`${sql} SELECT count(*)::int AS n FROM rows`, values),
  ]);
  return {
    period,
    total: total?.n ?? 0,
    page: q.page,
    pageSize: q.pageSize,
    items: rows.map((r) => ({
      id: r.id,
      name: pick(r.name_en, r.name_ar, locale),
      /** A branch's partner (and location), an offer's partner */
      extra: pick(r.extra_en, r.extra_ar, locale),
      partnerId: r.partner_id,
      /** Times opened in the app, and by how many members */
      opens: r.opens,
      viewers: r.viewers,
      /** Times used (redeemed), by how many members, what they saved */
      uses: r.uses,
      users: r.users,
      savings: Number(r.savings),
      /** uses / opens, null when never opened */
      conversion: r.conversion,
      lastAt: toIso(r.last_at),
    })),
  };
}

// Per member: everything they did in the period
const MEMBER_ORDER: Record<MemberQuery["sortBy"], string> = {
  opens: "place_opens + category_opens",
  categoryOpens: "category_opens",
  placeOpens: "place_opens",
  searches: "searches",
  uses: "uses",
  savings: "savings",
  last: "last_at",
  name: "lower(name)",
};

async function memberActivity(q: MemberQuery) {
  const period = periodOf(q);
  const values: unknown[] = [period.from, period.to];
  let search = "";
  if (q.search) {
    values.push(likePattern(q.search));
    search = `AND (m.name ILIKE $3 OR m.email ILIKE $3 OR m.phone ILIKE $3)`;
  }
  const sql = `
    WITH ev AS (
      SELECT member_id, count(*) FILTER (WHERE kind = 'category')::int AS category_opens,
             count(*) FILTER (WHERE kind IN ('partner', 'branch', 'offer'))::int AS place_opens, max(occurred_at) AS last_at
      FROM member_usage_events e WHERE ${inPeriod("e.occurred_at", "$1", "$2")} GROUP BY 1),
    se AS (
      SELECT member_id, sum(search_count)::int AS searches, max(searched_at) AS last_at
      FROM member_recent_searches s WHERE ${inPeriod("s.searched_at", "$1", "$2")} GROUP BY 1),
    us AS (
      SELECT member_id, count(*)::int AS uses, sum(savings) AS savings, max(redeemed_at) AS last_at
      FROM offer_redemptions r WHERE r.status = 'redeemed' AND ${inPeriod("r.redeemed_at", "$1", "$2")} GROUP BY 1),
    rows AS (
      SELECT m.id, m.name, m.email, m.phone, m.plan, ct.name_en AS card_en, ct.name_ar AS card_ar,
             COALESCE(ev.category_opens, 0) AS category_opens, COALESCE(ev.place_opens, 0) AS place_opens,
             COALESCE(se.searches, 0) AS searches, COALESCE(us.uses, 0) AS uses, COALESCE(us.savings, 0)::text AS savings,
             GREATEST(ev.last_at, se.last_at, us.last_at) AS last_at
      FROM members m LEFT JOIN card_types ct ON ct.key = m.plan
      LEFT JOIN ev ON ev.member_id = m.id LEFT JOIN se ON se.member_id = m.id LEFT JOIN us ON us.member_id = m.id
      WHERE (ev.member_id IS NOT NULL OR se.member_id IS NOT NULL OR us.member_id IS NOT NULL) ${search})`;
  const dir = q.sortDir === "asc" ? "ASC" : "DESC";
  const [rows, total] = await Promise.all([
    queryRows<{
      id: string; name: string; email: string | null; phone: string | null; plan: string | null; card_en: string | null; card_ar: string | null;
      category_opens: number; place_opens: number; searches: number; uses: number; savings: string; last_at: Date | null;
    }>(`${sql} SELECT * FROM rows ORDER BY ${MEMBER_ORDER[q.sortBy]} ${dir} NULLS LAST, lower(name), id LIMIT ${q.pageSize} OFFSET ${(q.page - 1) * q.pageSize}`, values),
    queryOne<{ n: number }>(`${sql} SELECT count(*)::int AS n FROM rows`, values),
  ]);
  return {
    period,
    total: total?.n ?? 0,
    page: q.page,
    pageSize: q.pageSize,
    items: rows.map((r) => ({
      member: { id: r.id, name: r.name, email: r.email, phone: r.phone },
      cardType: r.plan ? { key: r.plan, nameEn: r.card_en, nameAr: r.card_ar } : null,
      /** Categories opened; partners, branches and offers opened; searches; offers used and saved */
      categoryOpens: r.category_opens,
      placeOpens: r.place_opens,
      searches: r.searches,
      uses: r.uses,
      savings: Number(r.savings),
      lastAt: toIso(r.last_at),
    })),
  };
}

const permission = "reports.view";
// GET /api/v1/reports/usage/{partners|branches|offers}?dateFrom&dateTo&search&page&pageSize&sortBy=opens|viewers|uses|conversion|savings|last|name&sortDir
export const partners = route(async ({ req, locale }) => ok(await entityUsage("partners", parseQuery(req, query), locale)), { permission });
export const branches = route(async ({ req, locale }) => ok(await entityUsage("branches", parseQuery(req, query), locale)), { permission });
export const offers = route(async ({ req, locale }) => ok(await entityUsage("offers", parseQuery(req, query), locale)), { permission });
// GET /api/v1/reports/usage/members?(same)&sortBy=opens|categoryOpens|placeOpens|searches|uses|savings|last|name
//   -> per member: categoryOpens, placeOpens, searches, uses, savings, lastAt
export const members = route(async ({ req }) => ok(await memberActivity(parseQuery(req, memberQuery))), { permission });
