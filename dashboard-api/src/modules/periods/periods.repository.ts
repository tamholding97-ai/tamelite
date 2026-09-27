import { db, queryOne, queryRows, type Queryable } from "@/lib/db";

export interface PeriodRow {
  key: string;
  name_en: string;
  name_ar: string;
  months: number | null;
  sort_order: number;
  is_active: boolean;
  is_system: boolean;
  plan_count: number;
  member_count: number;
}

const SELECT = `
  SELECT p.key, p.name_en, p.name_ar, p.months, p.sort_order, p.is_active, p.is_system,
         (SELECT count(*)::int FROM card_type_prices cp WHERE cp.period_key = p.key AND cp.is_active) AS plan_count,
         (SELECT count(*)::int FROM members m WHERE m.membership_period = p.key AND m.status <> 'deleted') AS member_count
  FROM periods p`;

/** Every period, including inactive and the system "none" (the dashboard needs their names). */
export function listPeriods() {
  return queryRows<PeriodRow>(`${SELECT} ORDER BY p.sort_order, p.months NULLS LAST, p.key`);
}

export function findPeriod(key: string, q: Queryable = db) {
  return queryOne<PeriodRow>(`${SELECT} WHERE p.key = $1`, [key], q);
}

export async function insertPeriod(values: { key: string; nameEn: string; nameAr: string; months: number | null; isActive: boolean; sortOrder?: number }, userId: string) {
  await db.query(
    `INSERT INTO periods (key, name_en, name_ar, months, is_active, sort_order, updated_by)
     VALUES ($1, $2, $3, $4, $5, COALESCE($6, (SELECT COALESCE(max(sort_order), 0) + 10 FROM periods WHERE NOT is_system)), $7)`,
    [values.key, values.nameEn, values.nameAr, values.months, values.isActive, values.sortOrder ?? null, userId],
  );
}

const COLUMNS: Record<string, string> = { nameEn: "name_en", nameAr: "name_ar", months: "months", isActive: "is_active", sortOrder: "sort_order" };

export async function updatePeriod(key: string, changes: Record<string, unknown>, userId: string) {
  const sets: string[] = [];
  const values: unknown[] = [key, userId];
  for (const [field, value] of Object.entries(changes)) {
    if (value === undefined || !COLUMNS[field]) continue;
    values.push(value);
    sets.push(`${COLUMNS[field]} = $${values.length}`);
  }
  if (sets.length === 0) return;
  await db.query(`UPDATE periods SET ${sets.join(", ")}, updated_by = $2 WHERE key = $1`, values);
}

/** How long a period is (null = never ends). Used when a membership period starts. */
export async function periodMonths(key: string, q: Queryable = db) {
  const row = await queryOne<{ months: number | null }>(`SELECT months FROM periods WHERE key = $1`, [key], q);
  return row?.months ?? null;
}
