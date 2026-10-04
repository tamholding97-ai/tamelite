import { z } from "zod";
import { PAGE_SIZE_MAX } from "@/config/constants";
import { queryOne, queryRows } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { ok } from "@/lib/response";
import { parseBody, parseQuery, route } from "@/middleware/route";
import { dateRangeFilter } from "@/utils/sql-filters";
import { isoDate, isUuid, likePattern, optionalQuery, queryWithDefault } from "@/utils/validation";

// Offer redemptions from the app (who, what, where, when, with which device). Read-only, except
// voiding a mistaken one: kept with who voided it and why, and the member can use the offer again.

const manage = { permission: "redemptions.manage" };

const listQuery = z.object({
  // redeemed | void | attempts (claims that weren't finished: timed out or wrong codes)
  status: queryWithDefault(z.enum(["redeemed", "void", "attempts"]), "redeemed"),
  // Member (name, card number, email, phone), offer, partner, branch or reference
  search: optionalQuery(z.string().trim().max(120)),
  partnerId: optionalQuery(z.string().uuid()),
  dateFrom: optionalQuery(isoDate),
  dateTo: optionalQuery(isoDate),
  page: queryWithDefault(z.coerce.number().int().min(1), 1),
  pageSize: queryWithDefault(z.coerce.number().int().min(1).max(PAGE_SIZE_MAX), 20),
});

const voidBody = z.object({ reason: z.string().trim().min(3, "Write why it's voided").max(500) });

interface Row {
  id: string;
  status: string;
  member_id: string;
  member_name: string | null;
  card_number: string | null;
  card_type_key: string | null;
  member_email: string | null;
  member_phone: string | null;
  offer_id: string;
  offer_title_en: string;
  offer_title_ar: string;
  original_price: string | null;
  offer_price: string | null;
  savings: string | null;
  currency: string;
  partner_id: string;
  partner_name: string;
  partner_code: string | null;
  branch_id: string | null;
  branch_name: string | null;
  latitude: string | null;
  longitude: string | null;
  distance_m: number | null;
  device_id: string | null;
  platform: string | null;
  app_version: string | null;
  ip: string | null;
  locale: string | null;
  idempotency_key: string;
  code_attempts: number;
  claimed_at: Date;
  expires_at: Date;
  last_attempt_at: Date | null;
  redeemed_at: Date | null;
  available_again_at: Date | null;
  voided_at: Date | null;
  voided_by_name: string | null;
  void_reason: string | null;
  source: string;
  staff_name: string | null;
  staff_email: string | null;
}

const SELECT = `
  SELECT r.id, r.status, r.member_id, COALESCE(m.name, r.member_name) AS member_name, COALESCE(m.card_number, r.card_number) AS card_number,
         r.card_type_key, m.email AS member_email, m.phone AS member_phone,
         r.offer_id, r.offer_title_en, r.offer_title_ar, r.original_price::text, r.offer_price::text, r.savings::text, r.currency,
         r.partner_id, COALESCE(p.name_en, r.partner_name) AS partner_name, p.code AS partner_code,
         r.branch_id, COALESCE(b.name_en, r.branch_name) AS branch_name, r.latitude::text, r.longitude::text, r.distance_m,
         r.device_id, r.platform, r.app_version, r.ip, r.locale, r.idempotency_key, r.code_attempts,
         r.claimed_at, r.expires_at, r.last_attempt_at, r.redeemed_at, r.available_again_at, r.voided_at, u.name AS voided_by_name, r.void_reason,
         r.source, mu.name AS staff_name, mu.email AS staff_email
  FROM offer_redemptions r
  JOIN members m ON m.id = r.member_id
  LEFT JOIN partners p ON p.id = r.partner_id
  LEFT JOIN partner_branches b ON b.id = r.branch_id
  LEFT JOIN users u ON u.id = r.voided_by
  LEFT JOIN partner_users mu ON mu.id = r.partner_user_id`;

const num = (v: string | null) => (v === null ? null : Number(v));
const iso = (v: Date | null) => (v ? v.toISOString() : null);

function present(r: Row) {
  return {
    id: r.id,
    /** A short reference (the member sees it too) */
    reference: r.id.slice(0, 8).toUpperCase(),
    /** redeemed | void | pending | expired | failed */
    status: r.status,
    /** app_qr (the member's app) | card_qr (the membership card) | code (the earlier partner code) */
    source: r.source,
    /** The partner's staff member who scanned it */
    scannedBy: r.staff_name ? { name: r.staff_name, email: r.staff_email } : null,
    member: { id: r.member_id, name: r.member_name, cardNumber: r.card_number, cardType: r.card_type_key, email: r.member_email, phone: r.member_phone },
    offer: { id: r.offer_id, titleEn: r.offer_title_en, titleAr: r.offer_title_ar },
    originalPrice: num(r.original_price),
    offerPrice: num(r.offer_price),
    savings: num(r.savings),
    currency: r.currency,
    partner: { id: r.partner_id, name: r.partner_name, code: r.partner_code },
    branch: r.branch_id ? { id: r.branch_id, name: r.branch_name } : null,
    /** Where the member's phone was (when the app sent it) and how far from the branch */
    location: r.latitude !== null && r.longitude !== null ? { latitude: Number(r.latitude), longitude: Number(r.longitude), distanceM: r.distance_m } : null,
    device: { id: r.device_id, platform: r.platform, appVersion: r.app_version, ip: r.ip, language: r.locale },
    idempotencyKey: r.idempotency_key,
    codeAttempts: r.code_attempts,
    claimedAt: iso(r.claimed_at),
    expiresAt: iso(r.expires_at),
    lastAttemptAt: iso(r.last_attempt_at),
    redeemedAt: iso(r.redeemed_at),
    availableAgainAt: iso(r.available_again_at),
    voidedAt: iso(r.voided_at),
    voidedBy: r.voided_by_name,
    voidReason: r.void_reason,
  };
}

async function listRedemptions(filters: z.infer<typeof listQuery>) {
  const q = { where: [] as string[], values: [] as unknown[] };
  const push = (v: unknown) => {
    q.values.push(v);
    return `$${q.values.length}`;
  };
  q.where.push(filters.status === "attempts" ? `r.status IN ('pending', 'expired', 'failed')` : `r.status = ${push(filters.status)}`);
  if (filters.search) {
    const like = push(likePattern(filters.search));
    // A card number may be typed with spaces ("9010 0000 0017")
    const card = push(likePattern(filters.search.replace(/[\s-]/g, "")));
    q.where.push(`(COALESCE(m.name, r.member_name) ILIKE ${like} OR m.card_number ILIKE ${card} OR m.email ILIKE ${like} OR m.phone ILIKE ${like}
      OR r.offer_title_en ILIKE ${like} OR r.offer_title_ar ILIKE ${like} OR r.partner_name ILIKE ${like} OR p.name_en ILIKE ${like}
      OR r.branch_name ILIKE ${like} OR b.name_en ILIKE ${like} OR r.id::text ILIKE ${like})`);
  }
  if (filters.partnerId) q.where.push(`r.partner_id = ${push(filters.partnerId)}`);
  // Qatar days
  dateRangeFilter(q, `(COALESCE(r.redeemed_at, r.claimed_at) AT TIME ZONE 'Asia/Qatar')`, filters.dateFrom, filters.dateTo);
  const where = `WHERE ${q.where.join(" AND ")}`;
  const from = `FROM offer_redemptions r JOIN members m ON m.id = r.member_id LEFT JOIN partners p ON p.id = r.partner_id LEFT JOIN partner_branches b ON b.id = r.branch_id`;
  const filterValues = [...q.values];
  const n = filterValues.length;
  const [totals, rows, counts] = await Promise.all([
    queryOne<{ n: number; saved: string | null }>(`SELECT count(*)::int AS n, sum(r.savings)::text AS saved ${from} ${where}`, filterValues),
    queryRows<Row>(`${SELECT} ${where} ORDER BY COALESCE(r.redeemed_at, r.claimed_at) DESC, r.id LIMIT $${n + 1} OFFSET $${n + 2}`, [
      ...filterValues,
      filters.pageSize,
      (filters.page - 1) * filters.pageSize,
    ]),
    queryOne<{ redeemed: number; void: number; attempts: number }>(
      `SELECT count(*) FILTER (WHERE status = 'redeemed')::int AS redeemed, count(*) FILTER (WHERE status = 'void')::int AS void,
              count(*) FILTER (WHERE status IN ('pending', 'expired', 'failed'))::int AS attempts FROM offer_redemptions`,
    ),
  ]);
  return {
    items: rows.map(present),
    total: totals?.n ?? 0,
    /** Savings of the matching ones */
    totalSavings: Number(totals?.saved ?? 0),
    page: filters.page,
    pageSize: filters.pageSize,
    counts,
  };
}

async function findRedemption(id: string) {
  const row = isUuid(id) ? await queryOne<Row>(`${SELECT} WHERE r.id = $1`, [id]) : null;
  if (!row) throw new AppError("REDEMPTION_NOT_FOUND", "Redemption not found");
  return row;
}

// GET /api/v1/redemptions?status=redeemed|void|attempts&search=&partnerId=&dateFrom=&dateTo=&page=&pageSize=
//   -> { items, total, totalSavings, page, pageSize, counts: { redeemed, void, attempts } }
export const list = route(async ({ req }) => ok(await listRedemptions(parseQuery(req, listQuery))), manage);

// GET /api/v1/redemptions/:id  -> everything about one
export const detail = route<{ id: string }>(async ({ params }) => ok(present(await findRedemption(params.id))), manage);

// POST /api/v1/redemptions/:id/void  { reason }  -> voided (kept); the member can redeem the offer again
export const voidRedemption = route<{ id: string }>(async ({ req, params, user }) => {
  const { reason } = await parseBody(req, voidBody);
  const current = await findRedemption(params.id);
  if (current.status !== "redeemed") throw new AppError("REDEMPTION_NOT_REDEEMED", "Only redeemed offers can be voided");
  await queryOne(`UPDATE offer_redemptions SET status = 'void', voided_at = now(), voided_by = $2, void_reason = $3 WHERE id = $1 AND status = 'redeemed'`, [
    current.id,
    user.id,
    reason,
  ]);
  return ok(present(await findRedemption(current.id)));
}, manage);

const reportQuery = z.object({
  search: optionalQuery(z.string().trim().max(120)),
  partnerId: optionalQuery(z.string().uuid()),
  // ok | the reasons a scan was refused (see qr_scans.result)
  result: optionalQuery(z.string().trim().max(40)),
  dateFrom: optionalQuery(isoDate),
  dateTo: optionalQuery(isoDate),
  page: queryWithDefault(z.coerce.number().int().min(1), 1),
  pageSize: queryWithDefault(z.coerce.number().int().min(1).max(PAGE_SIZE_MAX), 20),
});

// GET /api/v1/redemptions/scans?search=&partnerId=&result=&dateFrom=&dateTo=&page=&pageSize=
//   -> { items: [{ id, scannedAt, kind, result, member, partner, branch, staff, offer, redemptionId, device }], total, page, pageSize }
// Every scan in the partner app, whatever the result.
export const scans = route(async ({ req }) => {
  const f = parseQuery(req, reportQuery);
  const q = { where: [] as string[], values: [] as unknown[] };
  const push = (v: unknown) => {
    q.values.push(v);
    return `$${q.values.length}`;
  };
  if (f.search) {
    const like = push(likePattern(f.search));
    const card = push(likePattern(f.search.replace(/[\s-]/g, "")));
    q.where.push(`(m.name ILIKE ${like} OR m.card_number ILIKE ${card} OR p.name_en ILIKE ${like} OR mu.name ILIKE ${like} OR mu.email ILIKE ${like} OR o.title_en ILIKE ${like})`);
  }
  if (f.partnerId) q.where.push(`s.partner_id = ${push(f.partnerId)}`);
  if (f.result) q.where.push(`s.result = ${push(f.result)}`);
  dateRangeFilter(q, `(s.scanned_at AT TIME ZONE 'Asia/Qatar')`, f.dateFrom, f.dateTo);
  const where = q.where.length ? `WHERE ${q.where.join(" AND ")}` : "";
  const from = `FROM qr_scans s JOIN partner_users mu ON mu.id = s.partner_user_id JOIN partners p ON p.id = s.partner_id
    LEFT JOIN partner_branches b ON b.id = s.branch_id LEFT JOIN members m ON m.id = s.member_id LEFT JOIN offers o ON o.id = s.offer_id`;
  const n = q.values.length;
  const [total, rows] = await Promise.all([
    queryOne<{ n: number }>(`SELECT count(*)::int AS n ${from} ${where}`, q.values),
    queryRows<{
      id: string; scanned_at: Date; qr_kind: string; result: string; member_id: string | null; member_name: string | null; card_number: string | null;
      partner_id: string; partner_name: string; branch_name: string | null; staff_name: string; offer_title: string | null; redemption_id: string | null;
      platform: string | null; app_version: string | null; ip: string | null;
    }>(
      `SELECT s.id, s.scanned_at, s.qr_kind, s.result, s.member_id, m.name AS member_name, m.card_number, s.partner_id, p.name_en AS partner_name,
              b.name_en AS branch_name, mu.name AS staff_name, o.title_en AS offer_title, s.redemption_id, s.platform, s.app_version, s.ip
       ${from} ${where} ORDER BY s.scanned_at DESC, s.id LIMIT $${n + 1} OFFSET $${n + 2}`,
      [...q.values, f.pageSize, (f.page - 1) * f.pageSize],
    ),
  ]);
  return ok({
    items: rows.map((r) => ({
      id: r.id,
      scannedAt: r.scanned_at.toISOString(),
      /** app (one offer) | card (the membership card) | unknown */
      kind: r.qr_kind,
      /** ok, or why it was refused */
      result: r.result,
      member: r.member_id ? { id: r.member_id, name: r.member_name, cardNumber: r.card_number } : null,
      partner: { id: r.partner_id, name: r.partner_name },
      branch: r.branch_name,
      staff: r.staff_name,
      offer: r.offer_title,
      redemptionId: r.redemption_id,
      device: { platform: r.platform, appVersion: r.app_version, ip: r.ip },
    })),
    total: total?.n ?? 0,
    page: f.page,
    pageSize: f.pageSize,
  });
}, manage);

// GET /api/v1/redemptions/partners?dateFrom=&dateTo= -> { items: [{ partner, scans, refused, redemptions, membersSaved, staff, lastScanAt }], totals }
// Per partner: how much they scanned and redeemed, and how much members saved there.
export const byPartner = route(async ({ req }) => {
  const f = parseQuery(req, reportQuery);
  const s = { where: [] as string[], values: [] as unknown[] };
  dateRangeFilter(s, `(x.at AT TIME ZONE 'Asia/Qatar')`, f.dateFrom, f.dateTo);
  const when = s.where.length ? `AND ${s.where.join(" AND ")}` : "";
  const rows = await queryRows<{ id: string; name: string; code: string | null; scans: number; refused: number; redemptions: number; saved: string | null; staff: number; last_scan: Date | null }>(
    `WITH sc AS (SELECT x.partner_id, count(*)::int AS scans, count(*) FILTER (WHERE x.result <> 'ok')::int AS refused, max(x.at) AS last_scan
                 FROM (SELECT partner_id, result, scanned_at AS at FROM qr_scans) x WHERE true ${when} GROUP BY x.partner_id),
          rd AS (SELECT x.partner_id, count(*)::int AS redemptions, sum(x.savings) AS saved
                 FROM (SELECT partner_id, savings, redeemed_at AS at FROM offer_redemptions WHERE status = 'redeemed') x WHERE true ${when} GROUP BY x.partner_id)
     SELECT p.id, p.name_en AS name, p.code, COALESCE(sc.scans, 0) AS scans, COALESCE(sc.refused, 0) AS refused, COALESCE(rd.redemptions, 0) AS redemptions,
            rd.saved::text AS saved, (SELECT count(*)::int FROM partner_users mu WHERE mu.partner_id = p.id AND mu.status = 'active') AS staff, sc.last_scan
     FROM partners p LEFT JOIN sc ON sc.partner_id = p.id LEFT JOIN rd ON rd.partner_id = p.id
     WHERE sc.partner_id IS NOT NULL OR rd.partner_id IS NOT NULL OR EXISTS (SELECT 1 FROM partner_users mu WHERE mu.partner_id = p.id)
     ORDER BY COALESCE(rd.redemptions, 0) DESC, COALESCE(sc.scans, 0) DESC, lower(p.name_en)`,
    s.values,
  );
  const items = rows.map((r) => ({
    partner: { id: r.id, name: r.name, code: r.code },
    scans: r.scans,
    /** Scans that didn't lead anywhere (expired, used, wrong partner...) */
    refused: r.refused,
    redemptions: r.redemptions,
    /** What members saved at this partner */
    membersSaved: Number(r.saved ?? 0),
    /** Active partner app accounts */
    staff: r.staff,
    lastScanAt: r.last_scan?.toISOString() ?? null,
  }));
  return ok({
    items,
    totals: {
      scans: items.reduce((a, i) => a + i.scans, 0),
      redemptions: items.reduce((a, i) => a + i.redemptions, 0),
      membersSaved: Math.round(items.reduce((a, i) => a + i.membersSaved, 0) * 100) / 100,
    },
  });
}, manage);
