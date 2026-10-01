import { queryOne, queryRows } from "@/lib/db";
import { NEW_DAYS } from "@/lib/list-options";
import { IN_CATEGORIES, LIVE, type BranchRow } from "@/modules/offers/offers.repository";

// Branches in the app: open branches of active partners, in a shown category (the branch's own,
// else its partner's).

export interface OpenBranchRow extends BranchRow {
  partner_id: string;
  partner_name_en: string;
  partner_name_ar: string;
  partner_phone: string | null;
  partner_email: string | null;
  partner_category_id: string | null;
  partner_description_en: string;
  partner_description_ar: string;
  /** Added in the last NEW_DAYS days */
  is_new: boolean;
}

const SELECT = `
  SELECT b.id, b.partner_id, b.partner_id AS offer_id, b.name_en, b.name_ar, b.address_en, b.address_ar, b.latitude::text, b.longitude::text,
         b.phones, b.email, b.opening_hours, COALESCE(b.category_id, p.category_id) AS category_id,
         p.name_en AS partner_name_en, p.name_ar AS partner_name_ar, p.phone AS partner_phone, p.email AS partner_email,
         p.category_id AS partner_category_id, p.description_en AS partner_description_en, p.description_ar AS partner_description_ar,
         b.created_at > now() - make_interval(days => ${NEW_DAYS}) AS is_new
  FROM partner_branches b JOIN partners p ON p.id = b.partner_id
  WHERE b.status = 'active' AND p.status = 'active' AND COALESCE(b.category_id, p.category_id) = ANY($1::uuid[])`;

/** Open branches in these categories: optionally of one partner, or matching a name (branch, partner or address). */
export function listOpenBranches(categoryIds: string[], filters: { partnerId?: string | null; search?: string | null } = {}) {
  return queryRows<OpenBranchRow>(
    `${SELECT}
       AND ($2::uuid IS NULL OR b.partner_id = $2::uuid)
       AND ($3::text IS NULL OR b.name_en ILIKE $3 OR b.name_ar ILIKE $3 OR p.name_en ILIKE $3 OR p.name_ar ILIKE $3
            OR b.address_en ILIKE $3 OR b.address_ar ILIKE $3)
     ORDER BY lower(p.name_en), b.sort_order, b.created_at, b.id`,
    [categoryIds, filters.partnerId ?? null, filters.search ?? null],
  );
}

export function findOpenBranch(id: string, categoryIds: string[]) {
  return queryOne<OpenBranchRow>(`${SELECT} AND b.id = $2`, [categoryIds, id]);
}

/** Offers available now at each branch (in these shown categories). */
export function liveOfferCountsByBranch(branchIds: string[], categoryIds: string[]) {
  if (branchIds.length === 0) return Promise.resolve([] as { branch_id: string; n: number }[]);
  return queryRows<{ branch_id: string; n: number }>(
    `SELECT b.id AS branch_id, count(*)::int AS n
     FROM partner_branches b
     JOIN offers o ON o.partner_id = b.partner_id
       AND (o.all_branches OR EXISTS (SELECT 1 FROM offer_branches ob WHERE ob.offer_id = o.id AND ob.branch_id = b.id))
     JOIN partners p ON p.id = o.partner_id
     WHERE b.id = ANY($1::uuid[]) AND ${LIVE} AND ${IN_CATEGORIES("$2")}
     GROUP BY b.id`,
    [branchIds, categoryIds],
  );
}

/** The prices of the offers available now at each branch (in these shown categories), for "Recommended". */
export function liveOfferPricesByBranch(branchIds: string[], categoryIds: string[]) {
  if (branchIds.length === 0) return Promise.resolve([] as { id: string; original: number | null; price: number | null }[]);
  return queryRows<{ id: string; original: number | null; price: number | null }>(
    `SELECT b.id, o.original_price::float AS original, o.offer_price::float AS price
     FROM partner_branches b
     JOIN offers o ON o.partner_id = b.partner_id
       AND (o.all_branches OR EXISTS (SELECT 1 FROM offer_branches ob WHERE ob.offer_id = o.id AND ob.branch_id = b.id))
     JOIN partners p ON p.id = o.partner_id
     WHERE b.id = ANY($1::uuid[]) AND ${LIVE} AND ${IN_CATEGORIES("$2")}`,
    [branchIds, categoryIds],
  );
}
