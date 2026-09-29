import type { Locale } from "@/config/constants";
import { AppError } from "@/lib/errors";
import { isUuid } from "@/utils/validation";
import { findBranch, insertBranch, listBranches, updateBranch, type BranchRow, type BranchValues } from "./branches.repository";
import type { CreateBranchBody, UpdateBranchBody } from "./branches.validation";
import { findPartner } from "./partners.repository";

// Branches: a partner's places, each with its map pin. Never deleted: a closed branch becomes
// inactive (offers limited to it stop showing there; an offer left with no active branch is hidden).

const pick = (en: string, ar: string, locale: Locale) => (locale === "ar" ? ar || en : en);
const coordinate = (v: string | null) => (v === null ? null : Number(v));
// Roughly Qatar, to warn about a pin placed far away (e.g. latitude and longitude swapped)
const QATAR = { minLat: 24.4, maxLat: 26.3, minLng: 50.6, maxLng: 51.8 };

export function presentBranch(row: BranchRow, locale: Locale) {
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
    phone: row.phone,
    email: row.email,
    isActive: row.status === "active",
    /** Active offers limited to this branch (offers for all branches aren't counted) */
    offerCount: row.offer_count,
  };
}

export type Branch = ReturnType<typeof presentBranch>;

export async function getBranches(partnerId: string, locale: Locale) {
  if (!isUuid(partnerId) || !(await findPartner(partnerId))) throw new AppError("PARTNER_NOT_FOUND", "Partner not found");
  return (await listBranches([partnerId])).map((row) => presentBranch(row, locale));
}

async function getBranch(id: string, locale: Locale) {
  const row = await findBranch(id);
  if (!row) throw new AppError("BRANCH_NOT_FOUND", "Branch not found");
  return presentBranch(row, locale);
}

export async function addBranch(partnerId: string, input: CreateBranchBody, userId: string, locale: Locale) {
  if (!isUuid(partnerId) || !(await findPartner(partnerId))) throw new AppError("PARTNER_NOT_FOUND", "Partner not found");
  return getBranch(await insertBranch(partnerId, input, userId), locale);
}

export async function editBranch(partnerId: string, id: string, changes: UpdateBranchBody, userId: string, locale: Locale) {
  const current = isUuid(id) ? await findBranch(id) : null;
  if (!current || current.partner_id !== partnerId) throw new AppError("BRANCH_NOT_FOUND", "Branch not found");
  const values: BranchValues = {
    nameEn: changes.nameEn ?? current.name_en,
    nameAr: changes.nameAr ?? current.name_ar,
    addressEn: changes.addressEn ?? current.address_en,
    addressAr: changes.addressAr ?? current.address_ar,
    latitude: changes.latitude !== undefined ? changes.latitude : coordinate(current.latitude),
    longitude: changes.longitude !== undefined ? changes.longitude : coordinate(current.longitude),
    phone: changes.phone !== undefined ? changes.phone : current.phone,
    email: changes.email !== undefined ? changes.email : current.email,
    isActive: changes.isActive ?? current.status === "active",
  };
  await updateBranch(id, values, userId);
  return getBranch(id, locale);
}
