import { z } from "zod";
import type { Locale } from "@/config/constants";
import { queryOne, queryRows } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { ok } from "@/lib/response";
import { parseQuery, route } from "@/middleware/route";
import { isoDate, isUuid, optionalQuery } from "@/utils/validation";
import { daysOf, inPeriod, pick, previousPeriod, qatarDay, TZ } from "./report-sql";
import { periodOf } from "./reports.service";

// Popular Locations report: offers used at each popular location (mall, area, hotel), which are used
// most, and per location which offers, partners and branches, when, and by whom. A use belongs to a
// location when it was redeemed at a branch in it; branches in no location are "No location" (id "none").

const query = z.object({ dateFrom: optionalQuery(isoDate), dateTo: optionalQuery(isoDate) });

// The location of a use: its branch's (NULL: no location)
const USES = `offer_redemptions r LEFT JOIN partner_branches b ON b.id = r.branch_id`;
// Offers live now at a branch: active, in their dates, and valid at it
const LIVE_OFFER_AT = (branch: string) =>
  `o.status = 'active' AND COALESCE(o.valid_from <= CURRENT_DATE, true) AND COALESCE(o.valid_to >= CURRENT_DATE, true)
   AND o.partner_id = ${branch}.partner_id
   AND (o.all_branches OR EXISTS (SELECT 1 FROM offer_branches ob WHERE ob.offer_id = o.id AND ob.branch_id = ${branch}.id))`;

async function locationsList(period: { from: string; to: string }, locale: Locale) {
  const before = previousPeriod(period);
  const rows = await queryRows<{
    id: string | null; name_en: string | null; name_ar: string | null; status: string | null; branches: number; live_offers: number;
    uses: number; members: number; savings: string; previous: number; top_offer_id: string | null; top_offer_en: string | null; top_offer_ar: string | null;
    top_partner: string | null; top_uses: number | null;
  }>(
    `WITH places AS (
       SELECT l.id, l.name_en, l.name_ar, l.status FROM popular_locations l WHERE l.status <> 'removed'
       UNION ALL SELECT NULL, NULL, NULL, NULL),
     uses AS (
       SELECT b.location_id AS id, count(*)::int AS uses, count(DISTINCT r.member_id)::int AS members, sum(r.savings) AS savings
       FROM ${USES} WHERE r.status = 'redeemed' AND ${inPeriod("r.redeemed_at", "$1", "$2")} GROUP BY 1),
     prev AS (
       SELECT b.location_id AS id, count(*)::int AS uses
       FROM ${USES} WHERE r.status = 'redeemed' AND ${inPeriod("r.redeemed_at", "$3", "$4")} GROUP BY 1),
     top AS (
       SELECT DISTINCT ON (b.location_id) b.location_id AS id, r.offer_id, r.offer_title_en, r.offer_title_ar, r.partner_name, count(*)::int AS n
       FROM ${USES} WHERE r.status = 'redeemed' AND ${inPeriod("r.redeemed_at", "$1", "$2")}
       GROUP BY b.location_id, r.offer_id, r.offer_title_en, r.offer_title_ar, r.partner_name
       ORDER BY b.location_id, n DESC)
     SELECT p.id, p.name_en, p.name_ar, p.status,
            (SELECT count(*)::int FROM partner_branches xb WHERE xb.location_id IS NOT DISTINCT FROM p.id AND xb.status = 'active') AS branches,
            (SELECT count(DISTINCT o.id)::int FROM partner_branches xb JOIN offers o ON ${LIVE_OFFER_AT("xb")}
              WHERE xb.location_id IS NOT DISTINCT FROM p.id AND xb.status = 'active') AS live_offers,
            COALESCE(u.uses, 0) AS uses, COALESCE(u.members, 0) AS members, COALESCE(u.savings, 0)::text AS savings, COALESCE(pv.uses, 0) AS previous,
            t.offer_id AS top_offer_id, t.offer_title_en AS top_offer_en, t.offer_title_ar AS top_offer_ar, t.partner_name AS top_partner, t.n AS top_uses
     FROM places p
     LEFT JOIN uses u ON u.id IS NOT DISTINCT FROM p.id
     LEFT JOIN prev pv ON pv.id IS NOT DISTINCT FROM p.id
     LEFT JOIN top t ON t.id IS NOT DISTINCT FROM p.id
     ORDER BY uses DESC, savings DESC, p.id IS NULL, lower(p.name_en)`,
    [period.from, period.to, before.from, before.to],
  );
  return {
    period,
    items: rows
      // "No location" only when it has branches or uses
      .filter((r) => r.id !== null || r.branches > 0 || r.uses > 0)
      .map((r) => ({
        /** null: branches in no popular location */
        id: r.id,
        name: r.id ? pick(r.name_en, r.name_ar, locale) : null,
        isActive: r.id ? r.status === "active" : null,
        /** Active branches in it, and offers live there now */
        branches: r.branches,
        liveOffers: r.live_offers,
        uses: r.uses,
        members: r.members,
        savings: Number(r.savings),
        /** Uses in the same length of time just before */
        previousUses: r.previous,
        topOffer: r.top_offer_id ? { id: r.top_offer_id, title: pick(r.top_offer_en, r.top_offer_ar, locale), partner: r.top_partner, uses: r.top_uses } : null,
      })),
  };
}

async function locationDetail(id: string, period: { from: string; to: string }, locale: Locale) {
  const none = id === "none";
  if (!none && !isUuid(id)) throw new AppError("LOCATION_NOT_FOUND", "Location not found");
  const location = none ? null : await queryOne<{ id: string; name_en: string; name_ar: string; status: string }>(`SELECT id, name_en, name_ar, status FROM popular_locations WHERE id = $1`, [id]);
  if (!none && !location) throw new AppError("LOCATION_NOT_FOUND", "Location not found");
  const before = previousPeriod(period);
  // $1 $2: the period; $3: the location (NULL for none)
  const at = `b.location_id IS NOT DISTINCT FROM $3::uuid`;
  const w = `r.status = 'redeemed' AND ${inPeriod("r.redeemed_at", "$1", "$2")} AND ${at}`;
  const values = [period.from, period.to, none ? null : id];
  const [totals, previous, firstTimers, offers, partners, branches, daily, heat, cards, live] = await Promise.all([
    queryOne<{ uses: number; members: number; savings: string }>(
      `SELECT count(*)::int AS uses, count(DISTINCT r.member_id)::int AS members, COALESCE(sum(r.savings), 0)::text AS savings FROM ${USES} WHERE ${w}`,
      values,
    ),
    queryOne<{ uses: number }>(
      `SELECT count(*)::int AS uses FROM ${USES} WHERE r.status = 'redeemed' AND ${inPeriod("r.redeemed_at", "$1", "$2")} AND ${at}`,
      [before.from, before.to, none ? null : id],
    ),
    // Members here whose first offer use ever was in the period (new), the others are returning
    queryOne<{ first_timers: number }>(
      `SELECT count(DISTINCT r.member_id)::int AS first_timers FROM ${USES} WHERE ${w}
         AND NOT EXISTS (SELECT 1 FROM offer_redemptions older WHERE older.member_id = r.member_id AND older.status = 'redeemed'
                         AND older.redeemed_at < ($1::date::timestamp AT TIME ZONE '${TZ}'))`,
      values,
    ),
    queryRows<{ id: string; en: string; ar: string; partner: string; uses: number; members: number; savings: string }>(
      `SELECT r.offer_id AS id, r.offer_title_en AS en, r.offer_title_ar AS ar, r.partner_name AS partner,
              count(*)::int AS uses, count(DISTINCT r.member_id)::int AS members, COALESCE(sum(r.savings), 0)::text AS savings
       FROM ${USES} WHERE ${w} GROUP BY 1, 2, 3, 4 ORDER BY uses DESC, savings DESC LIMIT 50`,
      values,
    ),
    queryRows<{ id: string; name: string; uses: number; members: number; savings: string }>(
      `SELECT r.partner_id AS id, r.partner_name AS name, count(*)::int AS uses, count(DISTINCT r.member_id)::int AS members, COALESCE(sum(r.savings), 0)::text AS savings
       FROM ${USES} WHERE ${w} GROUP BY 1, 2 ORDER BY uses DESC LIMIT 50`,
      values,
    ),
    queryRows<{ id: string; partner_id: string; name: string; partner: string; uses: number; members: number; savings: string }>(
      `SELECT r.branch_id AS id, r.partner_id, r.branch_name AS name, r.partner_name AS partner, count(*)::int AS uses,
              count(DISTINCT r.member_id)::int AS members, COALESCE(sum(r.savings), 0)::text AS savings
       FROM ${USES} WHERE ${w} AND r.branch_id IS NOT NULL GROUP BY 1, 2, 3, 4 ORDER BY uses DESC LIMIT 50`,
      values,
    ),
    queryRows<{ day: string; uses: number }>(
      `SELECT to_char(${qatarDay("r.redeemed_at")}, 'YYYY-MM-DD') AS day, count(*)::int AS uses FROM ${USES} WHERE ${w} GROUP BY 1`,
      values,
    ),
    queryRows<{ dow: number; hour: number; count: number }>(
      `SELECT extract(isodow FROM r.redeemed_at AT TIME ZONE '${TZ}')::int AS dow, extract(hour FROM r.redeemed_at AT TIME ZONE '${TZ}')::int AS hour, count(*)::int AS count
       FROM ${USES} WHERE ${w} GROUP BY 1, 2`,
      values,
    ),
    queryRows<{ key: string | null; en: string | null; ar: string | null; uses: number; members: number }>(
      `SELECT r.card_type_key AS key, ct.name_en AS en, ct.name_ar AS ar, count(*)::int AS uses, count(DISTINCT r.member_id)::int AS members
       FROM ${USES} LEFT JOIN card_types ct ON ct.key = r.card_type_key WHERE ${w} GROUP BY 1, 2, 3 ORDER BY uses DESC`,
      values,
    ),
    queryOne<{ branches: number; live_offers: number }>(
      `SELECT count(DISTINCT xb.id)::int AS branches,
              (SELECT count(DISTINCT o.id)::int FROM partner_branches yb JOIN offers o ON ${LIVE_OFFER_AT("yb")}
                WHERE yb.location_id IS NOT DISTINCT FROM $1::uuid AND yb.status = 'active') AS live_offers
       FROM partner_branches xb WHERE xb.location_id IS NOT DISTINCT FROM $1::uuid AND xb.status = 'active'`,
      [none ? null : id],
    ),
  ]);
  const byDay = new Map(daily.map((d) => [d.day, d.uses]));
  const members = totals?.members ?? 0;
  const newMembers = firstTimers?.first_timers ?? 0;
  return {
    period,
    location: location ? { id: location.id, name: pick(location.name_en, location.name_ar, locale), isActive: location.status === "active" } : null,
    totals: {
      uses: totals?.uses ?? 0,
      members,
      savings: Number(totals?.savings ?? 0),
      previousUses: previous?.uses ?? 0,
      /** Members whose first offer use ever was in the period, and the others */
      newMembers,
      returningMembers: members - newMembers,
      branches: live?.branches ?? 0,
      liveOffers: live?.live_offers ?? 0,
    },
    offers: offers.map((o) => ({ id: o.id, title: pick(o.en, o.ar, locale), partner: o.partner, uses: o.uses, members: o.members, savings: Number(o.savings) })),
    partners: partners.map((p) => ({ id: p.id, name: p.name, uses: p.uses, members: p.members, savings: Number(p.savings) })),
    branches: branches.map((b) => ({ id: b.id, partnerId: b.partner_id, name: b.name, partner: b.partner, uses: b.uses, members: b.members, savings: Number(b.savings) })),
    daily: daysOf(period).map((day) => ({ day, uses: byDay.get(day) ?? 0 })),
    /** [{ dow: 1 (Mon) … 7 (Sun), hour, count }] */
    heatmap: heat,
    byCardType: cards.map((c) => ({ key: c.key, name: pick(c.en, c.ar, locale) ?? c.key, uses: c.uses, members: c.members })),
  };
}

const permission = "reports.view";
// GET /api/v1/reports/locations?dateFrom&dateTo -> { period, items: [{ id (null: no location), name, branches, liveOffers, uses, members, savings, previousUses, topOffer }] }: most used first
export const list = route(async ({ req, locale }) => ok(await locationsList(periodOf(parseQuery(req, query)), locale)), { permission });
// GET /api/v1/reports/locations/:id?dateFrom&dateTo  (id "none": branches in no location)
//   -> { period, location, totals, offers, partners, branches, daily, heatmap, byCardType }
export const detail = route<{ id: string }>(
  async ({ req, params, locale }) => ok(await locationDetail(params.id, periodOf(parseQuery(req, query)), locale)),
  { permission },
);
