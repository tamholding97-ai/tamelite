import type { Locale } from "@/config/constants";
import { isOpenNow, qatarNow } from "@/lib/opening-hours";
import { AppError } from "@/lib/errors";
import { picturesFor, type Picture } from "@/modules/attachments/attachments.service";
import { categoryLookup } from "@/modules/categories/categories.service";
import { isUuid } from "@/utils/validation";
import { findBranch, insertBranch, listBranches, updateBranch, type BranchRow, type BranchValues } from "./branches.repository";
import type { CreateBranchBody, UpdateBranchBody } from "./branches.validation";
import { findPartner, updatePartner } from "./partners.repository";
import { queryOne } from "@/lib/db";
import { checkCategory } from "./partners.service";

// Branches: a partner's places, each with its map pin. Never deleted: a closed branch becomes
// inactive (offers limited to it stop showing there; an offer left with no active branch is hidden).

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
  // A new partner (inactive, no branches yet) becomes active with its first branch, and shows in the app
  const { n: branchesBefore } = (await queryOne<{ n: number }>(`SELECT count(*)::int AS n FROM partner_branches WHERE partner_id = $1`, [partnerId]))!;
  const id = await insertBranch(partnerId, { ...input, categoryId }, userId);
  let partnerActivated = false;
  if (partner.status !== "active" && branchesBefore === 0 && input.isActive !== false) {
    await updatePartner(partnerId, { status: "active" }, userId);
    partnerActivated = true;
  }
  return { ...(await getBranch(id, locale)), /** The partner was switched to active by this first branch */ partnerActivated };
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
  };
  if (changes.categoryId && changes.categoryId !== current.category_id) {
    const partner = await findPartner(partnerId);
    if (!partner?.category_id) throw new AppError("PARTNER_NO_CATEGORY", "Set the partner's category first");
    await checkBranchCategory(partner.category_id, changes.categoryId, locale);
  }
  await updateBranch(id, values, userId);
  return getBranch(id, locale);
}
