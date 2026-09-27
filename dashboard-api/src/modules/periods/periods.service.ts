import type { Locale } from "@/config/constants";
import { isUniqueViolation } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { localized } from "@/lib/locale";
import { findPeriod, insertPeriod, listPeriods, updatePeriod, type PeriodRow } from "./periods.repository";
import type { CreatePeriodBody, UpdatePeriodBody } from "./periods.validation";

const notFound = () => new AppError("PERIOD_NOT_FOUND", "Period not found");

export function presentPeriod(row: PeriodRow, locale: Locale) {
  return {
    key: row.key,
    name: localized(row as unknown as Record<string, unknown>, "name", locale),
    nameEn: row.name_en,
    nameAr: row.name_ar,
    /** Length in months; null = never ends */
    months: row.months,
    sortOrder: row.sort_order,
    isActive: row.is_active,
    /** "none" (free cards): shown by name only, never edited */
    isSystem: row.is_system,
    /** Plans that offer it, and members who have it now */
    planCount: row.plan_count,
    memberCount: row.member_count,
  };
}

export async function getPeriods(locale: Locale) {
  return (await listPeriods()).map((row) => presentPeriod(row, locale));
}

/** "6_months", "2_years", "never", or from the English name */
function keyFor(input: CreatePeriodBody) {
  if (input.key) return input.key;
  if (input.months === null) return input.nameEn.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40) || "never";
  if (input.months % 12 === 0) return input.months === 12 ? "1_year" : `${input.months / 12}_years`;
  return input.months === 1 ? "1_month" : `${input.months}_months`;
}

export async function addPeriod(input: CreatePeriodBody, userId: string, locale: Locale) {
  const key = keyFor(input);
  try {
    await insertPeriod({ ...input, key }, userId);
  } catch (error) {
    if (isUniqueViolation(error)) throw new AppError("PERIOD_ALREADY_EXISTS", "A period with this length or key already exists");
    throw error;
  }
  return presentPeriod((await findPeriod(key))!, locale);
}

/**
 * Edit a period, or turn it off / on (isActive). Periods are never deleted: an inactive one isn't
 * offered for new cards or renewals, and members who have it keep it. A new length applies to
 * periods started from now on.
 */
export async function editPeriod(key: string, changes: UpdatePeriodBody, userId: string, locale: Locale) {
  const period = await findPeriod(key);
  if (!period) throw notFound();
  if (period.is_system) throw new AppError("PERIOD_IS_SYSTEM", "This period is used by free cards and can't be changed");
  await updatePeriod(key, changes, userId);
  return presentPeriod((await findPeriod(key))!, locale);
}
