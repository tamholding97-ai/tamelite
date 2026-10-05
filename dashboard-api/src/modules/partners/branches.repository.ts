import { db, queryOne, queryRows, type Queryable } from "@/lib/db";

export interface BranchRow {
  id: string;
  partner_id: string;
  name_en: string;
  name_ar: string;
  address_en: string;
  address_ar: string;
  latitude: string | null;
  longitude: string | null;
  phones: string[];
  email: string | null;
  opening_hours: { day: number; slots: { opens: string; closes: string }[] }[] | null;
  category_id: string | null;
  status: "active" | "inactive";
  /** Why it's inactive: 'manual' (an admin) or 'no_offers' (automatic, back on with an offer) */
  inactive_reason: "manual" | "no_offers" | null;
  location_id: string | null;
  location_name_en: string | null;
  location_name_ar: string | null;
  location_active: boolean | null;
  sort_order: number;
  offer_count: number;
  /** It has an offer (active, in its dates, for it or for all branches): what keeps it active */
  has_offer: boolean;
}

const SELECT = `SELECT b.id, b.partner_id, b.name_en, b.name_ar, b.address_en, b.address_ar, b.latitude::text, b.longitude::text,
                       b.phones, b.email, b.opening_hours, b.category_id, b.status, b.inactive_reason, b.sort_order,
                       b.location_id, l.name_en AS location_name_en, l.name_ar AS location_name_ar, l.status = 'active' AS location_active,
                       (SELECT count(*)::int FROM offer_branches ob JOIN offers o ON o.id = ob.offer_id
                        WHERE ob.branch_id = b.id AND o.status = 'active' AND NOT o.all_branches) AS offer_count,
                       EXISTS (SELECT 1 FROM offers o
                               WHERE o.partner_id = b.partner_id AND o.status = 'active'
                                 AND (o.valid_from IS NULL OR o.valid_from <= CURRENT_DATE) AND (o.valid_to IS NULL OR o.valid_to >= CURRENT_DATE)
                                 AND (o.all_branches OR EXISTS (SELECT 1 FROM offer_branches ob WHERE ob.offer_id = o.id AND ob.branch_id = b.id))) AS has_offer
                FROM partner_branches b LEFT JOIN popular_locations l ON l.id = b.location_id`;

/** Branches of some partners (active and inactive), in their order. */
export function listBranches(partnerIds: string[], q: Queryable = db) {
  if (partnerIds.length === 0) return Promise.resolve([] as BranchRow[]);
  return queryRows<BranchRow>(`${SELECT} WHERE b.partner_id = ANY($1::uuid[]) ORDER BY b.sort_order, b.created_at`, [partnerIds], q);
}

export function findBranch(id: string, q: Queryable = db) {
  return queryOne<BranchRow>(`${SELECT} WHERE b.id = $1`, [id], q);
}

export interface BranchValues {
  nameEn: string;
  nameAr: string;
  addressEn: string;
  addressAr: string;
  latitude: number | null;
  longitude: number | null;
  phones: string[];
  email: string | null;
  openingHours: { day: number; slots: { opens: string; closes: string }[] }[] | null;
  categoryId: string | null;
  isActive: boolean;
  /** When inactive: 'manual' (an admin) or 'no_offers' (switched back on by its first offer) */
  inactiveReason: "manual" | "no_offers" | null;
  /** The popular location it's in (optional) */
  locationId: string | null;
}

export async function insertBranch(partnerId: string, v: BranchValues, userId: string) {
  const row = await queryOne<{ id: string }>(
    `INSERT INTO partner_branches (partner_id, name_en, name_ar, address_en, address_ar, latitude, longitude, phones, status, created_by, updated_by, email, category_id, opening_hours, inactive_reason, location_id, sort_order)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $10, $11, $12, $13, $14, $15,
             (SELECT COALESCE(max(sort_order), 0) + 10 FROM partner_branches WHERE partner_id = $1))
     RETURNING id`,
    [
      partnerId,
      v.nameEn,
      v.nameAr,
      v.addressEn,
      v.addressAr,
      v.latitude,
      v.longitude,
      v.phones,
      v.isActive ? "active" : "inactive",
      userId,
      v.email,
      v.categoryId,
      v.openingHours === null ? null : JSON.stringify(v.openingHours),
      v.isActive ? null : v.inactiveReason ?? "manual",
      v.locationId,
    ],
  );
  return row!.id;
}

export async function updateBranch(id: string, v: BranchValues, userId: string) {
  await db.query(
    `UPDATE partner_branches SET name_en = $2, name_ar = $3, address_en = $4, address_ar = $5, latitude = $6, longitude = $7,
                                 phones = $8, status = $9, updated_by = $10, email = $11, category_id = $12, opening_hours = $13,
                                 inactive_reason = $14, location_id = $15
     WHERE id = $1`,
    [
      id,
      v.nameEn,
      v.nameAr,
      v.addressEn,
      v.addressAr,
      v.latitude,
      v.longitude,
      v.phones,
      v.isActive ? "active" : "inactive",
      userId,
      v.email,
      v.categoryId,
      v.openingHours === null ? null : JSON.stringify(v.openingHours),
      v.isActive ? null : v.inactiveReason ?? "manual",
      v.locationId,
    ],
  );
}

/** The branches an offer is limited to (when it isn't valid at all branches). */
export function listOfferBranches(offerIds: string[]) {
  if (offerIds.length === 0) return Promise.resolve([] as { offer_id: string; branch_id: string; name_en: string; name_ar: string; status: string }[]);
  return queryRows<{ offer_id: string; branch_id: string; name_en: string; name_ar: string; status: string }>(
    `SELECT ob.offer_id, b.id AS branch_id, b.name_en, b.name_ar, b.status
     FROM offer_branches ob JOIN partner_branches b ON b.id = ob.branch_id
     WHERE ob.offer_id = ANY($1::uuid[]) ORDER BY b.sort_order, b.created_at`,
    [offerIds],
  );
}

export async function setOfferBranches(offerId: string, branchIds: string[], q: Queryable = db) {
  await q.query(`DELETE FROM offer_branches WHERE offer_id = $1`, [offerId]);
  if (branchIds.length) {
    await q.query(`INSERT INTO offer_branches (offer_id, branch_id) SELECT $1, unnest($2::uuid[])`, [offerId, branchIds]);
  }
}
