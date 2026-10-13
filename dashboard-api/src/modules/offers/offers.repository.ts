import { db, queryOne, queryRows, type Queryable } from "@/lib/db";
import { likePattern } from "@/utils/validation";
import type { ListOffersQuery } from "./offers.validation";

export interface OfferRow {
  id: string;
  partner_id: string;
  partner_name_en: string;
  partner_name_ar: string;
  partner_active: boolean;
  partner_category_id: string | null;
  title_en: string;
  title_ar: string;
  description_en: string;
  description_ar: string;
  terms_en: string[];
  terms_ar: string[];
  original_price: string | null;
  offer_price: string | null;
  currency: string;
  valid_from: string | null;
  valid_to: string | null;
  status: "active" | "inactive";
  all_branches: boolean;
  /** valid_to has passed (server date) */
  expired: boolean;
  /** valid_from is still to come (server date) */
  upcoming: boolean;
  likes: number;
  /** Times members opened it in the app */
  views: number;
  /** Times it was used (redeemed) */
  redemptions: number;
  created_at: Date;
}

const SELECT = `SELECT o.id, o.partner_id, p.name_en AS partner_name_en, p.name_ar AS partner_name_ar, p.status = 'active' AS partner_active,
                       p.category_id AS partner_category_id, o.title_en, o.title_ar, o.description_en, o.description_ar, o.terms_en, o.terms_ar,
                       o.original_price::text, o.offer_price::text, o.currency, o.valid_from::text, o.valid_to::text, o.status, o.all_branches,
                       COALESCE(o.valid_to < CURRENT_DATE, false) AS expired, COALESCE(o.valid_from > CURRENT_DATE, false) AS upcoming,
                       (SELECT count(*)::int FROM member_favorite_offers f WHERE f.offer_id = o.id AND f.removed_at IS NULL) AS likes,
                       (SELECT count(*)::int FROM member_usage_events e WHERE e.offer_id = o.id AND e.kind = 'offer') AS views,
                       (SELECT count(*)::int FROM offer_redemptions r WHERE r.offer_id = o.id AND r.status = 'redeemed') AS redemptions,
                       o.created_at
                FROM offers o JOIN partners p ON p.id = o.partner_id`;

const SORT_SQL: Record<ListOffersQuery["sortBy"], string> = {
  createdAt: "o.created_at",
  title: "lower(o.title_en)",
  offerPrice: "o.offer_price",
  validTo: "o.valid_to",
  likes: "likes",
  views: "views",
  redemptions: "redemptions",
};

/** `categoryIds`: the chosen category and everything under it. */
export async function listOffers(filters: ListOffersQuery, categoryIds: string[] | null) {
  const values: unknown[] = [filters.status];
  const where = ["o.status = $1"];
  if (categoryIds) {
    // In one of these categories through a branch it's valid at (or its partner)
    values.push(categoryIds);
    where.push(`o.id IN (SELECT offer_id FROM offer_places WHERE category_id = ANY($${values.length}::uuid[]))`);
  }
  if (filters.partnerId) {
    values.push(filters.partnerId);
    where.push(`o.partner_id = $${values.length}`);
  }
  if (filters.branchId) {
    values.push(filters.branchId);
    const i = values.length;
    where.push(`((o.all_branches AND o.partner_id = (SELECT partner_id FROM partner_branches WHERE id = $${i}))
      OR EXISTS (SELECT 1 FROM offer_branches ob WHERE ob.offer_id = o.id AND ob.branch_id = $${i}))`);
  }
  if (filters.search) {
    values.push(likePattern(filters.search));
    const i = values.length;
    where.push(`(o.title_en ILIKE $${i} OR o.title_ar ILIKE $${i} OR p.name_en ILIKE $${i} OR p.name_ar ILIKE $${i})`);
  }
  const whereSql = `WHERE ${where.join(" AND ")}`;
  const total = await queryOne<{ count: number }>(`SELECT count(*)::int AS count FROM offers o JOIN partners p ON p.id = o.partner_id ${whereSql}`, values);
  values.push(filters.pageSize, (filters.page - 1) * filters.pageSize);
  const dir = filters.sortDir === "asc" ? "ASC" : "DESC";
  const rows = await queryRows<OfferRow>(
    `${SELECT} ${whereSql}
     ORDER BY ${SORT_SQL[filters.sortBy]} ${dir} NULLS LAST, o.created_at DESC, o.id
     LIMIT $${values.length - 1} OFFSET $${values.length}`,
    values,
  );
  return { rows, total: total?.count ?? 0 };
}

export async function offerCounts() {
  const row = await queryOne<{ active: number; inactive: number }>(
    `SELECT count(*) FILTER (WHERE status = 'active')::int AS active, count(*) FILTER (WHERE status = 'inactive')::int AS inactive FROM offers`,
  );
  return row ?? { active: 0, inactive: 0 };
}

export function findOffer(id: string, q: Queryable = db) {
  return queryOne<OfferRow>(`${SELECT} WHERE o.id = $1`, [id], q);
}

/** How an offer has been used: redemptions (redeemed ones), members, what they saved, the last one. */
export async function offerUsage(id: string) {
  const row = await queryOne<{ redemptions: number; members: number; savings: string; last_at: Date | null; views: number; viewers: number }>(
    `SELECT count(*)::int AS redemptions, count(DISTINCT member_id)::int AS members, COALESCE(sum(savings), 0)::text AS savings,
            max(redeemed_at) AS last_at,
            (SELECT count(*)::int FROM member_usage_events e WHERE e.offer_id = $1 AND e.kind = 'offer') AS views,
            (SELECT count(DISTINCT e.member_id)::int FROM member_usage_events e WHERE e.offer_id = $1 AND e.kind = 'offer') AS viewers
     FROM offer_redemptions WHERE offer_id = $1 AND status = 'redeemed'`,
    [id],
  );
  return {
    redemptions: row?.redemptions ?? 0,
    members: row?.members ?? 0,
    savings: Number(row?.savings ?? 0),
    lastRedeemedAt: row?.last_at?.toISOString() ?? null,
    /** Times members opened it in the app, and how many members */
    views: row?.views ?? 0,
    viewers: row?.viewers ?? 0,
  };
}

export function findPartnerState(id: string) {
  return queryOne<{ active: boolean; inactive_reason: string | null; category_id: string | null }>(
    `SELECT status = 'active' AS active, inactive_reason, category_id FROM partners WHERE id = $1`,
    [id],
  );
}

/** Where each offer can be used: the category of each branch (or the partner), and whether it's open. */
export function listOfferPlaces(offerIds: string[]) {
  if (offerIds.length === 0) return Promise.resolve([] as { offer_id: string; category_id: string | null; is_open: boolean }[]);
  return queryRows<{ offer_id: string; category_id: string | null; is_open: boolean }>(
    `SELECT DISTINCT offer_id, category_id, is_open FROM offer_places WHERE offer_id = ANY($1::uuid[])`,
    [offerIds],
  );
}

export interface OfferValues {
  partnerId: string;
  titleEn: string;
  titleAr: string;
  descriptionEn: string;
  descriptionAr: string;
  termsEn: string[];
  termsAr: string[];
  originalPrice: number | null;
  offerPrice: number | null;
  currency: string;
  validFrom: string | null;
  validTo: string | null;
  isActive: boolean;
  allBranches: boolean;
}

export async function insertOffer(v: OfferValues, userId: string) {
  const row = await queryOne<{ id: string }>(
    `INSERT INTO offers (partner_id, title_en, title_ar, description_en, description_ar, terms_en, terms_ar,
                         original_price, offer_price, currency, valid_from, valid_to, status, created_by, updated_by, all_branches)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $14, $15) RETURNING id`,
    [
      v.partnerId,
      v.titleEn,
      v.titleAr,
      v.descriptionEn,
      v.descriptionAr,
      v.termsEn,
      v.termsAr,
      v.originalPrice,
      v.offerPrice,
      v.currency,
      v.validFrom,
      v.validTo,
      v.isActive ? "active" : "inactive",
      userId,
      v.allBranches,
    ],
  );
  return row!.id;
}

export async function updateOffer(id: string, v: OfferValues, userId: string) {
  await db.query(
    `UPDATE offers SET partner_id = $2, title_en = $3, title_ar = $4, description_en = $5, description_ar = $6,
                       terms_en = $7, terms_ar = $8, original_price = $9, offer_price = $10, currency = $11, valid_from = $12,
                       valid_to = $13, status = $14, updated_by = $15, all_branches = $16
     WHERE id = $1`,
    [
      id,
      v.partnerId,
      v.titleEn,
      v.titleAr,
      v.descriptionEn,
      v.descriptionAr,
      v.termsEn,
      v.termsAr,
      v.originalPrice,
      v.offerPrice,
      v.currency,
      v.validFrom,
      v.validTo,
      v.isActive ? "active" : "inactive",
      userId,
      v.allBranches,
    ],
  );
}

/**
 * Offers whose last day has passed (server date) become inactive. updated_by is cleared: the
 * system did it, not an admin. Returns the offers it ended.
 */
export function deactivateEndedOffers(q: Queryable = db) {
  return queryRows<{ id: string }>(
    `UPDATE offers SET status = 'inactive', updated_by = NULL
     WHERE status = 'active' AND valid_to < CURRENT_DATE
     RETURNING id`,
    [],
    q,
  );
}

/** Today on the server (YYYY-MM-DD). */
export async function serverToday() {
  const row = await queryOne<{ today: string }>(`SELECT CURRENT_DATE::text AS today`);
  return row!.today;
}
