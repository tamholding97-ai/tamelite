import { queryOne, queryRows } from "@/lib/db";
import { NEW_DAYS } from "@/lib/list-options";
import { IN_CATEGORIES, LIVE, type BranchRow } from "@/modules/offers/offers.repository";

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

// Active partners in (or with an active branch in) these shown categories
const IN_SHOWN = (param: string) => `p.status = 'active' AND (p.category_id = ANY(${param}::uuid[]) OR EXISTS (
  SELECT 1 FROM partner_branches b WHERE b.partner_id = p.id AND b.status = 'active' AND b.category_id = ANY(${param}::uuid[])))`;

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
     WHERE b.partner_id = ANY($1::uuid[]) AND b.status = 'active'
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
