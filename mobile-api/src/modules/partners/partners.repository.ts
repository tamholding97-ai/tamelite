import { queryOne, queryRows } from "@/lib/db";
import { NEW_DAYS } from "@/lib/list-options";
import { BRANCH_HAS_OFFER, IN_CATEGORIES, LIVE, type BranchRow } from "@/modules/offers/offers.repository";

export interface PartnerRow {
  id: string;
  name_en: string;
  name_ar: string;
  category_id: string | null;
  phone: string | null;
  email: string | null;
  description_en: string;
  description_ar: string;
  /** Added in the last NEW_DAYS days */
  is_new: boolean;
}

// Active partners with an open branch that has a live offer, in these shown categories (the branch's
// category, else the partner's): a partner with nothing to offer isn't sent
const IN_SHOWN = (param: string) => `p.status = 'active' AND EXISTS (
  SELECT 1 FROM partner_branches b WHERE b.partner_id = p.id AND b.status = 'active' AND ${BRANCH_HAS_OFFER}
    AND COALESCE(b.category_id, p.category_id) = ANY(${param}::uuid[]))`;

/** Every active partner in these categories (optionally matching a name), by name. */
export function listActivePartners(categoryIds: string[], search: string | null) {
  return queryRows<PartnerRow>(
    `SELECT p.id, p.name_en, p.name_ar, p.category_id, p.phone, p.email, p.description_en, p.description_ar,
            p.created_at > now() - make_interval(days => ${NEW_DAYS}) AS is_new FROM partners p
     WHERE ${IN_SHOWN("$1")} AND ($2::text IS NULL OR p.name_en ILIKE $2 OR p.name_ar ILIKE $2)
     ORDER BY lower(p.name_en), p.id`,
    [categoryIds, search],
  );
}

export function findActivePartner(id: string, categoryIds: string[]) {
  return queryOne<PartnerRow>(`SELECT p.id, p.name_en, p.name_ar, p.category_id, p.phone, p.email, p.description_en, p.description_ar,
            p.created_at > now() - make_interval(days => ${NEW_DAYS}) AS is_new FROM partners p WHERE p.id = $1 AND ${IN_SHOWN("$2")}`, [
    id,
    categoryIds,
  ]);
}

/** The open branches of some partners, in order (category: the branch's, else the partner's). */
export function openBranches(partnerIds: string[]) {
  if (partnerIds.length === 0) return Promise.resolve([] as (BranchRow & { partner_id: string })[]);
  return queryRows<BranchRow & { partner_id: string }>(
    `SELECT b.partner_id, b.partner_id AS offer_id, b.id, b.name_en, b.name_ar, b.address_en, b.address_ar, b.latitude::text, b.longitude::text,
            b.phones, b.email, b.opening_hours, COALESCE(b.category_id, p.category_id) AS category_id
     FROM partner_branches b JOIN partners p ON p.id = b.partner_id
     WHERE b.partner_id = ANY($1::uuid[]) AND b.status = 'active' AND ${BRANCH_HAS_OFFER}
     ORDER BY b.sort_order, b.created_at`,
    [partnerIds],
  );
}

/** Offers available now per partner (in these shown categories). */
export function liveOfferCountsByPartner(partnerIds: string[], categoryIds: string[]) {
  if (partnerIds.length === 0) return Promise.resolve([] as { partner_id: string; n: number }[]);
  return queryRows<{ partner_id: string; n: number }>(
    `SELECT o.partner_id, count(*)::int AS n FROM offers o JOIN partners p ON p.id = o.partner_id
     WHERE o.partner_id = ANY($1::uuid[]) AND ${LIVE} AND ${IN_CATEGORIES("$2")}
     GROUP BY o.partner_id`,
    [partnerIds, categoryIds],
  );
}

/** The prices of each partner's offers available now (in these shown categories), for "Recommended". */
export function liveOfferPricesByPartner(partnerIds: string[], categoryIds: string[]) {
  if (partnerIds.length === 0) return Promise.resolve([] as { id: string; original: number | null; price: number | null }[]);
  return queryRows<{ id: string; original: number | null; price: number | null }>(
    `SELECT o.partner_id AS id, o.original_price::float AS original, o.offer_price::float AS price
     FROM offers o JOIN partners p ON p.id = o.partner_id
     WHERE o.partner_id = ANY($1::uuid[]) AND ${LIVE} AND ${IN_CATEGORIES("$2")}`,
    [partnerIds, categoryIds],
  );
}

// ---------------------------------------------------------------- My List (liked partners)

/** Which of these partners the member has in My List. */
export async function likedPartnerIds(memberId: string, partnerIds: string[]) {
  if (partnerIds.length === 0) return new Set<string>();
  const rows = await queryRows<{ partner_id: string }>(
    `SELECT partner_id FROM member_favorite_partners WHERE member_id = $1 AND partner_id = ANY($2::uuid[]) AND removed_at IS NULL`,
    [memberId, partnerIds],
  );
  return new Set(rows.map((r) => r.partner_id));
}

/** The member's liked partners that are active (in these shown categories), the last liked first. */
export function listLikedPartners(memberId: string, categoryIds: string[]) {
  return queryRows<PartnerRow>(
    `SELECT p.id, p.name_en, p.name_ar, p.category_id, p.phone, p.email, p.description_en, p.description_ar,
            p.created_at > now() - make_interval(days => ${NEW_DAYS}) AS is_new
     FROM member_favorite_partners f JOIN partners p ON p.id = f.partner_id
     WHERE f.member_id = $1 AND f.removed_at IS NULL AND ${IN_SHOWN("$2")}
     ORDER BY f.liked_at DESC, p.id`,
    [memberId, categoryIds],
  );
}

/** Liked (again: a removed like comes back with a new date). */
export async function likePartner(memberId: string, partnerId: string) {
  await queryRows(
    `INSERT INTO member_favorite_partners (member_id, partner_id) VALUES ($1, $2)
     ON CONFLICT (member_id, partner_id) DO UPDATE SET liked_at = now(), removed_at = NULL
       WHERE member_favorite_partners.removed_at IS NOT NULL`,
    [memberId, partnerId],
  );
}

/** Removed from My List (the row is kept with removed_at). */
export async function unlikePartner(memberId: string, partnerId: string) {
  await queryRows(`UPDATE member_favorite_partners SET removed_at = now() WHERE member_id = $1 AND partner_id = $2 AND removed_at IS NULL`, [
    memberId,
    partnerId,
  ]);
}

export async function partnerExists(id: string) {
  const row = await queryOne<{ found: boolean }>(`SELECT EXISTS (SELECT 1 FROM partners WHERE id = $1) AS found`, [id]);
  return Boolean(row?.found);
}

/** The partners that joined most recently (active, in these shown categories), the newest first. */
export function listNewPartners(categoryIds: string[], limit: number) {
  return queryRows<PartnerRow & { joined_at: Date }>(
    `SELECT p.id, p.name_en, p.name_ar, p.category_id, p.phone, p.email, p.description_en, p.description_ar,
            p.created_at > now() - make_interval(days => ${NEW_DAYS}) AS is_new, p.joined_at
     FROM partners p
     WHERE p.joined_at IS NOT NULL AND ${IN_SHOWN("$1")}
     ORDER BY p.joined_at DESC, p.id LIMIT $2`,
    [categoryIds, limit],
  );
}
