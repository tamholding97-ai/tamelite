import { queryOne, queryRows } from "@/lib/db";
import { NEW_DAYS } from "@/lib/list-options";

// An offer is live (shown in the app) while it's active, its partner is active, today (server
// date) is inside its dates, and - when it's limited to some branches - one of them is open. Its
// category must also be shown: that's checked in the service.
/** In one of these categories through an open branch it's valid at (or its partner): the offer_places view */
export const IN_CATEGORIES = (param: string) => `o.id IN (SELECT offer_id FROM offer_places WHERE is_open AND category_id = ANY(${param}::uuid[]))`;

// The app's chain: category -> sub-category -> partner -> branch -> offer. Nothing empty is sent: a
// branch only with a live offer there, a partner only with such a branch, a category only with such a
// branch in it or under it (categories.service), a popular location / promotion likewise.
/** The branch (alias `b`) has a live offer now: its partner's, active, in its dates, for all branches or for it. */
export const BRANCH_HAS_OFFER = `EXISTS (SELECT 1 FROM offers lo WHERE lo.partner_id = b.partner_id AND lo.status = 'active'
  AND (lo.valid_from IS NULL OR lo.valid_from <= CURRENT_DATE) AND (lo.valid_to IS NULL OR lo.valid_to >= CURRENT_DATE)
  AND (lo.all_branches OR EXISTS (SELECT 1 FROM offer_branches lob WHERE lob.offer_id = lo.id AND lob.branch_id = b.id)))`;
/** The partner (alias `p`) is active and has an open branch with a live offer. */
export const PARTNER_HAS_BRANCH = `p.status = 'active' AND EXISTS (SELECT 1 FROM partner_branches b WHERE b.partner_id = p.id AND b.status = 'active' AND ${BRANCH_HAS_OFFER})`;

export const LIVE = `o.status = 'active' AND p.status = 'active'
              AND (o.valid_from IS NULL OR o.valid_from <= CURRENT_DATE) AND (o.valid_to IS NULL OR o.valid_to >= CURRENT_DATE)
              AND (o.all_branches OR EXISTS (SELECT 1 FROM offer_branches ob JOIN partner_branches b ON b.id = ob.branch_id
                                             WHERE ob.offer_id = o.id AND b.status = 'active'))`;

export interface OfferRow {
  id: string;
  partner_category_id: string | null;
  partner_id: string;
  partner_name_en: string;
  partner_name_ar: string;
  partner_phone: string | null;
  partner_email: string | null;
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
  is_live: boolean;
  /** Added in the last NEW_DAYS days */
  is_new: boolean;
  is_liked: boolean;
  liked_at: Date | null;
}

const SELECT = (memberParam: string) => `
  SELECT o.id, p.category_id AS partner_category_id, o.partner_id, p.name_en AS partner_name_en, p.name_ar AS partner_name_ar,
         p.phone AS partner_phone, p.email AS partner_email,
         o.title_en, o.title_ar, o.description_en, o.description_ar, o.terms_en, o.terms_ar,
         o.original_price::text, o.offer_price::text, o.currency, o.valid_from::text, o.valid_to::text,
         (${LIVE}) AS is_live, o.created_at > now() - make_interval(days => ${NEW_DAYS}) AS is_new, f.member_id IS NOT NULL AS is_liked, f.liked_at
  FROM offers o
  JOIN partners p ON p.id = o.partner_id
  LEFT JOIN member_favorite_offers f ON f.offer_id = o.id AND f.member_id = ${memberParam} AND f.removed_at IS NULL`;

/** Which categories each live offer is in (through its open branches, or its partner). */
export function livePlaces() {
  return queryRows<{ offer_id: string; category_id: string }>(
    `SELECT DISTINCT pl.offer_id, pl.category_id FROM offer_places pl
     JOIN offers o ON o.id = pl.offer_id JOIN partners p ON p.id = o.partner_id
     WHERE pl.is_open AND pl.category_id IS NOT NULL AND ${LIVE}`,
  );
}

/** The categories some offers are in, through their open branches (or partner). */
export function openPlaces(offerIds: string[]) {
  if (offerIds.length === 0) return Promise.resolve([] as { offer_id: string; category_id: string | null }[]);
  return queryRows<{ offer_id: string; category_id: string | null }>(
    `SELECT DISTINCT offer_id, category_id FROM offer_places WHERE is_open AND offer_id = ANY($1::uuid[])`,
    [offerIds],
  );
}

/**
 * Live offers in these categories (optionally matching a title, description or partner name), in the dashboard's order then newest first.
 * `count: false` skips counting them all (`total` is then the rows read): for callers that read every row anyway.
 */
export async function listLiveOffers(
  memberId: string,
  categoryIds: string[],
  page: number,
  pageSize: number,
  search: string | null = null,
  { count = true }: { count?: boolean } = {},
) {
  const matches = (param: string) =>
    `(${param}::text IS NULL OR o.title_en ILIKE ${param} OR o.title_ar ILIKE ${param} OR p.name_en ILIKE ${param} OR p.name_ar ILIKE ${param}
      OR o.description_en ILIKE ${param} OR o.description_ar ILIKE ${param})`;
  const [total, rows] = await Promise.all([
    count
      ? queryOne<{ n: number }>(
          `SELECT count(*)::int AS n FROM offers o JOIN partners p ON p.id = o.partner_id WHERE ${LIVE} AND ${IN_CATEGORIES("$1")} AND ${matches("$2")}`,
          [categoryIds, search],
        )
      : null,
    queryRows<OfferRow>(
      `${SELECT("$1")} WHERE ${LIVE} AND ${IN_CATEGORIES("$2")} AND ${matches("$5")}
       ORDER BY o.sort_order, o.created_at DESC, o.id LIMIT $3 OFFSET $4`,
      [memberId, categoryIds, pageSize, (page - 1) * pageSize, search],
    ),
  ]);
  return { rows, total: count ? (total?.n ?? 0) : rows.length };
}

export function findOffer(memberId: string, offerId: string) {
  return queryOne<OfferRow>(`${SELECT("$1")} WHERE o.id = $2`, [memberId, offerId]);
}

/**
 * My List: the member's liked offers that are live now (in these shown categories), the last liked
 * first. A like on an offer that's turned off stays in the database and shows again if the offer does.
 */
export async function listFavorites(memberId: string, categoryIds: string[], page: number, pageSize: number) {
  const total = await queryOne<{ n: number }>(
    `SELECT count(*)::int AS n FROM member_favorite_offers f
     JOIN offers o ON o.id = f.offer_id JOIN partners p ON p.id = o.partner_id
     WHERE f.member_id = $1 AND f.removed_at IS NULL AND ${LIVE} AND ${IN_CATEGORIES("$2")}`,
    [memberId, categoryIds],
  );
  const rows = await queryRows<OfferRow>(
    `${SELECT("$1")} WHERE f.member_id IS NOT NULL AND ${LIVE} AND ${IN_CATEGORIES("$2")}
     ORDER BY f.liked_at DESC, o.id LIMIT $3 OFFSET $4`,
    [memberId, categoryIds, pageSize, (page - 1) * pageSize],
  );
  return { rows, total: total?.n ?? 0 };
}

/** Liked (again): a removed like comes back with a new date. Returns whether it changed anything. */
export async function likeOffer(memberId: string, offerId: string) {
  const rows = await queryRows<{ offer_id: string }>(
    `INSERT INTO member_favorite_offers (member_id, offer_id) VALUES ($1, $2)
     ON CONFLICT (member_id, offer_id) DO UPDATE SET liked_at = now(), removed_at = NULL
       WHERE member_favorite_offers.removed_at IS NOT NULL
     RETURNING offer_id`,
    [memberId, offerId],
  );
  return rows.length > 0;
}

/** Removed from My List (the row is kept with removed_at). */
export async function unlikeOffer(memberId: string, offerId: string) {
  const rows = await queryRows<{ offer_id: string }>(
    `UPDATE member_favorite_offers SET removed_at = now() WHERE member_id = $1 AND offer_id = $2 AND removed_at IS NULL RETURNING offer_id`,
    [memberId, offerId],
  );
  return rows.length > 0;
}

export async function offerExists(offerId: string) {
  const row = await queryOne<{ found: boolean }>(`SELECT EXISTS (SELECT 1 FROM offers WHERE id = $1) AS found`, [offerId]);
  return Boolean(row?.found);
}

export interface BranchRow {
  offer_id: string;
  id: string;
  name_en: string;
  name_ar: string;
  address_en: string;
  address_ar: string;
  latitude: string | null;
  longitude: string | null;
  phones: string[];
  email: string | null;
  opening_hours: { day: number; slots: { opens: string; closes: string }[] }[] | null;
  /** The branch's category, else the partner's */
  category_id: string | null;
}

/** The open branches where each offer can be used: all the partner's, or only the chosen ones. */
export function offerBranches(offerIds: string[]) {
  if (offerIds.length === 0) return Promise.resolve([] as BranchRow[]);
  return queryRows<BranchRow>(
    `SELECT o.id AS offer_id, b.id, b.name_en, b.name_ar, b.address_en, b.address_ar, b.latitude::text, b.longitude::text, b.phones, b.email, b.opening_hours,
            COALESCE(b.category_id, p.category_id) AS category_id
     FROM offers o
     JOIN partners p ON p.id = o.partner_id
     JOIN partner_branches b ON b.partner_id = o.partner_id AND b.status = 'active'
     WHERE o.id = ANY($1::uuid[])
       AND (o.all_branches OR EXISTS (SELECT 1 FROM offer_branches ob WHERE ob.offer_id = o.id AND ob.branch_id = b.id))
     ORDER BY b.sort_order, b.created_at`,
    [offerIds],
  );
}

/**
 * The other live offers of the same partner (the "Menu" of a place), in these shown categories.
 * With `branchId`, only those that can be used at that branch. Dashboard order, then newest.
 * `count: false` skips counting them all (`total` is then the rows read).
 */
export async function listPartnerOffers(
  memberId: string,
  partnerId: string,
  excludeId: string | null,
  branchId: string | null,
  categoryIds: string[],
  offset: number,
  limit: number,
  { count = true }: { count?: boolean } = {},
) {
  const atBranch = `($4::uuid IS NULL OR o.all_branches OR EXISTS (SELECT 1 FROM offer_branches ob WHERE ob.offer_id = o.id AND ob.branch_id = $4::uuid))`;
  const where = `o.partner_id = $2 AND ($3::uuid IS NULL OR o.id <> $3::uuid) AND ${LIVE} AND ${atBranch} AND ${IN_CATEGORIES("$5")}`;
  const [total, rows] = await Promise.all([
    count
      ? queryOne<{ n: number }>(`SELECT count(*)::int AS n FROM offers o JOIN partners p ON p.id = o.partner_id WHERE $1::uuid IS NOT NULL AND ${where}`, [
          memberId,
          partnerId,
          excludeId,
          branchId,
          categoryIds,
        ])
      : null,
    limit > 0
      ? queryRows<OfferRow>(`${SELECT("$1")} WHERE ${where} ORDER BY o.sort_order, o.created_at DESC, o.id LIMIT $6 OFFSET $7`, [
          memberId,
          partnerId,
          excludeId,
          branchId,
          categoryIds,
          limit,
          offset,
        ])
      : ([] as OfferRow[]),
  ]);
  return { rows, total: count ? (total?.n ?? 0) : rows.length };
}

/** Offers this member redeemed that can't be redeemed again yet (one month after redeeming). */
export function activeRedemptions(memberId: string, offerIds: string[]) {
  if (offerIds.length === 0) return Promise.resolve([] as { offer_id: string; redeemed_at: Date; available_again_at: Date }[]);
  return queryRows<{ offer_id: string; redeemed_at: Date; available_again_at: Date }>(
    `SELECT DISTINCT ON (offer_id) offer_id, redeemed_at, available_again_at FROM offer_redemptions
     WHERE member_id = $1 AND offer_id = ANY($2::uuid[]) AND status = 'redeemed' AND available_again_at > now()
     ORDER BY offer_id, available_again_at DESC`,
    [memberId, offerIds],
  );
}
