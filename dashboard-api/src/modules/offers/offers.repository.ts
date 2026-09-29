import { db, queryOne, queryRows, type Queryable } from "@/lib/db";
import { likePattern } from "@/utils/validation";
import type { ListOffersQuery } from "./offers.validation";

export interface OfferRow {
  id: string;
  partner_id: string;
  partner_name_en: string;
  partner_name_ar: string;
  partner_active: boolean;
  category_id: string;
  title_en: string;
  title_ar: string;
  description_en: string;
  description_ar: string;
  terms_en: string;
  terms_ar: string;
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
  created_at: Date;
}

const SELECT = `SELECT o.id, o.partner_id, p.name_en AS partner_name_en, p.name_ar AS partner_name_ar, p.status = 'active' AS partner_active,
                       o.category_id, o.title_en, o.title_ar, o.description_en, o.description_ar, o.terms_en, o.terms_ar,
                       o.original_price::text, o.offer_price::text, o.currency, o.valid_from::text, o.valid_to::text, o.status, o.all_branches,
                       COALESCE(o.valid_to < CURRENT_DATE, false) AS expired, COALESCE(o.valid_from > CURRENT_DATE, false) AS upcoming,
                       (SELECT count(*)::int FROM member_favorite_offers f WHERE f.offer_id = o.id AND f.removed_at IS NULL) AS likes,
                       o.created_at
                FROM offers o JOIN partners p ON p.id = o.partner_id`;

const SORT_SQL: Record<ListOffersQuery["sortBy"], string> = {
  createdAt: "o.created_at",
  title: "lower(o.title_en)",
  offerPrice: "o.offer_price",
  validTo: "o.valid_to",
  likes: "likes",
};

/** `categoryIds`: the chosen category and everything under it. */
export async function listOffers(filters: ListOffersQuery, categoryIds: string[] | null) {
  const values: unknown[] = [filters.status];
  const where = ["o.status = $1"];
  if (categoryIds) {
    values.push(categoryIds);
    where.push(`o.category_id = ANY($${values.length}::uuid[])`);
  }
  if (filters.partnerId) {
    values.push(filters.partnerId);
    where.push(`o.partner_id = $${values.length}`);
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

export async function partnerIsActive(id: string) {
  const row = await queryOne<{ active: boolean }>(`SELECT status = 'active' AS active FROM partners WHERE id = $1`, [id]);
  return row ? row.active : null;
}

export interface OfferValues {
  partnerId: string;
  categoryId: string;
  titleEn: string;
  titleAr: string;
  descriptionEn: string;
  descriptionAr: string;
  termsEn: string;
  termsAr: string;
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
    `INSERT INTO offers (partner_id, category_id, title_en, title_ar, description_en, description_ar, terms_en, terms_ar,
                         original_price, offer_price, currency, valid_from, valid_to, status, created_by, updated_by, all_branches)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $15, $16) RETURNING id`,
    [
      v.partnerId,
      v.categoryId,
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
    `UPDATE offers SET partner_id = $2, category_id = $3, title_en = $4, title_ar = $5, description_en = $6, description_ar = $7,
                       terms_en = $8, terms_ar = $9, original_price = $10, offer_price = $11, currency = $12, valid_from = $13,
                       valid_to = $14, status = $15, updated_by = $16, all_branches = $17
     WHERE id = $1`,
    [
      id,
      v.partnerId,
      v.categoryId,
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
