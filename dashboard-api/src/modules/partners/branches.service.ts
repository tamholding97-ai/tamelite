import type { Locale } from "@/config/constants";
import { isOpenNow, qatarNow } from "@/lib/opening-hours";
import { AppError } from "@/lib/errors";
import { queryOne } from "@/lib/db";
import { picturesFor, type Picture } from "@/modules/attachments/attachments.service";
import { categoryLookup } from "@/modules/categories/categories.service";
import { isUuid } from "@/utils/validation";
import { findBranch, insertBranch, listBranches, updateBranch, type BranchRow, type BranchValues } from "./branches.repository";
import type { CreateBranchBody, UpdateBranchBody } from "./branches.validation";
import { findPartner, syncLiveStatus, updatePartner } from "./partners.repository";
import { checkCategory } from "./partners.service";

// Branches: a partner's places, each with its map pin. Never deleted: a closed branch becomes
// inactive (offers limited to it stop showing there; an offer left with no active branch is hidden).
// A branch is active when added and changes only when an admin changes it; its partner follows
// (active with its first active branch, see syncLiveStatus). The app shows a branch only while it has
// a live offer (checked in the Mobile API): `hasOffer` tells the admin.

const pick = (en: string, ar: string, locale: Locale) => (locale === "ar" ? ar || en : en);
const coordinate = (v: string | null) => (v === null ? null : Number(v));
// Roughly Qatar, to warn about a pin placed far away (e.g. latitude and longitude swapped)
const QATAR = { minLat: 24.4, maxLat: 26.3, minLng: 50.6, maxLng: 51.8 };

type Lookup = Awaited<ReturnType<typeof categoryLookup>>;

/** A branch is in its partner's category or a sub-category of it (and it must be shown). */
async function checkBranchCategory(partnerCategoryId: string, categoryId: string, locale: Locale) {
  const categories = await categoryLookup(locale);
  checkCategory(categories, categoryId);
  if (!categories.subtree(partnerCategoryId).includes(categoryId)) {
    throw new AppError("BRANCH_CATEGORY_OUTSIDE_PARTNER", "A branch can only be in its partner's category or a sub-category of it");
  }
}

/** A branch can be put in an active popular location (one it's already in may stay after it's made inactive). */
async function checkLocation(id: string) {
  const row = await queryOne<{ status: string }>(`SELECT status FROM popular_locations WHERE id = $1`, [id]);
  if (!row || row.status === "removed") throw new AppError("LOCATION_NOT_FOUND", "Popular location not found");
  if (row.status !== "active") throw new AppError("LOCATION_INACTIVE", "This popular location is inactive");
}

/** `logo`: the branch's own logo (null: the app shows the partner's). */
export function presentBranch(row: BranchRow, locale: Locale, categories: Lookup, logo: Picture | null = null) {
  const latitude = coordinate(row.latitude);
  const longitude = coordinate(row.longitude);
  return {
    id: row.id,
    partnerId: row.partner_id,
    name: pick(row.name_en, row.name_ar, locale),
    nameEn: row.name_en,
    nameAr: row.name_ar,
    address: pick(row.address_en, row.address_ar, locale),
    addressEn: row.address_en,
    addressAr: row.address_ar,
    latitude,
    longitude,
    /** No pin yet (carried over from the old location text) */
    hasPin: latitude !== null,
    /** The pin is outside Qatar: probably a mistake */
    outsideQatar:
      latitude !== null && longitude !== null && (latitude < QATAR.minLat || latitude > QATAR.maxLat || longitude < QATAR.minLng || longitude > QATAR.maxLng),
    /** In order; the first is the main one */
    phones: row.phones,
    email: row.email,
    /** 7 days (1 = Monday), each with its time ranges (none = closed); null = not set */
    openingHours: row.opening_hours,
    /** Open right now (Qatar time); null when the hours aren't set */
    isOpenNow: isOpenNow(row.opening_hours),
    /** Today in Qatar (1 = Monday), to highlight it in the week */
    today: qatarNow().day,
    /** The partner's category or a sub-category of it ({ id, name, path, isShown }) */
    category: categories.present(row.category_id),
    isActive: row.status === "active",
    /** Why it's inactive: "manual" (an admin); null when active */
    inactiveReason: row.status === "active" ? null : (row.inactive_reason ?? "manual"),
    /** It has a live offer (active, in its dates, for it or for all branches): without one the app doesn't show it */
    hasOffer: row.has_offer,
    /** The popular location it's in (a mall, an area...), or null */
    location: row.location_id ? { id: row.location_id, name: pick(row.location_name_en ?? "", row.location_name_ar ?? "", locale), isActive: row.location_active === true } : null,
    /** Its own logo; null = the partner's logo is used */
    logo,
    /** Active offers limited to this branch (offers for all branches aren't counted) */
    offerCount: row.offer_count,
  };
}

export type Branch = ReturnType<typeof presentBranch>;

export async function getBranches(partnerId: string, locale: Locale) {
  if (!isUuid(partnerId) || !(await findPartner(partnerId))) throw new AppError("PARTNER_NOT_FOUND", "Partner not found");
  const [rows, categories] = await Promise.all([listBranches([partnerId]), categoryLookup(locale)]);
  const logos = await picturesFor(
    "branch",
    rows.map((r) => r.id),
  );
  return rows.map((row) => presentBranch(row, locale, categories, logos.get(row.id)?.logo ?? null));
}

async function getBranch(id: string, locale: Locale) {
  const row = await findBranch(id);
  if (!row) throw new AppError("BRANCH_NOT_FOUND", "Branch not found");
  const [categories, logos] = await Promise.all([categoryLookup(locale), picturesFor("branch", [row.id])]);
  return presentBranch(row, locale, categories, logos.get(row.id)?.logo ?? null);
}

export async function addBranch(partnerId: string, input: CreateBranchBody, userId: string, locale: Locale) {
  const partner = isUuid(partnerId) ? await findPartner(partnerId) : null;
  if (!partner) throw new AppError("PARTNER_NOT_FOUND", "Partner not found");
  // The partner's category, or a sub-category of it
  if (!partner.category_id) throw new AppError("PARTNER_NO_CATEGORY", "Set the partner's category first");
  const categoryId = input.categoryId ?? partner.category_id;
  if (input.categoryId) await checkBranchCategory(partner.category_id, input.categoryId, locale);
  // A new branch is active (unless added as inactive), and so is its partner: an inactive partner is
  // switched on by adding a branch, whatever made it inactive (offers can then be added). Members see
  // them only once a branch has a live offer.
  if (input.locationId) await checkLocation(input.locationId);
  const id = await insertBranch(partnerId, { ...input, categoryId, isActive: input.isActive !== false, inactiveReason: input.isActive === false ? "manual" : null }, userId);
  if (input.isActive !== false) await activatePartner(partnerId, userId);
  await syncLiveStatus(partnerId);
  const after = await findPartner(partnerId);
  return {
    ...(await getBranch(id, locale)),
    /** The partner was switched to active by this branch */
    partnerActivated: partner.status !== "active" && after?.status === "active",
  };
}

export async function editBranch(partnerId: string, id: string, changes: UpdateBranchBody, userId: string, locale: Locale) {
  const current = isUuid(id) ? await findBranch(id) : null;
  if (!current || current.partner_id !== partnerId) throw new AppError("BRANCH_NOT_FOUND", "Branch not found");
  // An active partner keeps at least one active branch
  if (changes.isActive === false && current.status === "active") {
    const partner = await findPartner(partnerId);
    if (partner?.status === "active" && partner.branch_count <= 1) {
      throw new AppError("LAST_ACTIVE_BRANCH", "This is the partner's only active branch. Add another branch, or make the partner inactive first.");
    }
  }
  const values: BranchValues = {
    nameEn: changes.nameEn ?? current.name_en,
    nameAr: changes.nameAr ?? current.name_ar,
    addressEn: changes.addressEn ?? current.address_en,
    addressAr: changes.addressAr ?? current.address_ar,
    latitude: changes.latitude !== undefined ? changes.latitude : coordinate(current.latitude),
    longitude: changes.longitude !== undefined ? changes.longitude : coordinate(current.longitude),
    phones: changes.phones ?? current.phones,
    openingHours: changes.openingHours !== undefined ? changes.openingHours : current.opening_hours,
    email: changes.email !== undefined ? changes.email : current.email,
    categoryId: changes.categoryId ?? current.category_id,
    isActive: changes.isActive ?? current.status === "active",
    locationId: changes.locationId !== undefined ? changes.locationId : current.location_id,
    // Made inactive by an admin
    inactiveReason: "manual",
  };
  if (changes.categoryId && changes.categoryId !== current.category_id) {
    const partner = await findPartner(partnerId);
    if (!partner?.category_id) throw new AppError("PARTNER_NO_CATEGORY", "Set the partner's category first");
    await checkBranchCategory(partner.category_id, changes.categoryId, locale);
  }
  if (changes.locationId && changes.locationId !== current.location_id) await checkLocation(changes.locationId);
  await updateBranch(id, values, userId);
  // Reopening a branch switches its partner on too
  if (changes.isActive === true && current.status !== "active") await activatePartner(partnerId, userId);
  await syncLiveStatus(partnerId);
  return getBranch(id, locale);
}

/** An inactive partner becomes active (with an active branch, so offers can be added to it). */
async function activatePartner(partnerId: string, userId: string) {
  const partner = await findPartner(partnerId);
  if (partner && partner.status !== "active") await updatePartner(partnerId, { status: "active", inactiveReason: null }, userId);
}
