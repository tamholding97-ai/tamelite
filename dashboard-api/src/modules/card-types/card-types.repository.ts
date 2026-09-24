import { db, queryOne, queryRows, type Queryable } from "@/lib/db";
import type { CardTypeRow } from "./card-types.types";

const SELECT = `
  SELECT ct.id, ct.key, ct.name_en, ct.name_ar, ct.description_en, ct.description_ar,
         ct.price::text AS price, ct.is_active, ct.sort_order,
         (SELECT count(*)::int FROM members m WHERE m.plan = ct.key) AS member_count,
         (SELECT count(*)::int FROM card_requests cr WHERE cr.card_type = ct.key) AS request_count
  FROM card_types ct`;

export function listCardTypes({ includeInactive }: { includeInactive: boolean }) {
  return queryRows<CardTypeRow>(
    `${SELECT} ${includeInactive ? "" : "WHERE ct.is_active"} ORDER BY ct.sort_order, ct.name_en`,
  );
}

export function findCardTypeById(id: string, q: Queryable = db) {
  return queryOne<CardTypeRow>(`${SELECT} WHERE ct.id = $1`, [id], q);
}

export function findCardTypeByKey(key: string, q: Queryable = db) {
  return queryOne<CardTypeRow>(`${SELECT} WHERE ct.key = $1`, [key], q);
}

export async function insertCardType(values: {
  key: string;
  nameEn: string;
  nameAr: string;
  descriptionEn: string;
  descriptionAr: string;
  price: number;
  isActive: boolean;
  sortOrder?: number;
}) {
  const row = await queryOne<{ id: string }>(
    `INSERT INTO card_types (key, name_en, name_ar, description_en, description_ar, price, is_active, sort_order)
     VALUES ($1, $2, $3, $4, $5, $6, $7,
             COALESCE($8, (SELECT COALESCE(max(sort_order), 0) + 10 FROM card_types)))
     RETURNING id`,
    [
      values.key,
      values.nameEn,
      values.nameAr,
      values.descriptionEn,
      values.descriptionAr,
      values.price,
      values.isActive,
      values.sortOrder ?? null,
    ],
  );
  return row!.id;
}

const COLUMNS: Record<string, string> = {
  nameEn: "name_en",
  nameAr: "name_ar",
  descriptionEn: "description_en",
  descriptionAr: "description_ar",
  price: "price",
  isActive: "is_active",
  sortOrder: "sort_order",
};

export async function updateCardType(id: string, changes: Record<string, unknown>) {
  const sets: string[] = [];
  const values: unknown[] = [id];
  for (const [field, value] of Object.entries(changes)) {
    if (value === undefined || !COLUMNS[field]) continue;
    values.push(value);
    sets.push(`${COLUMNS[field]} = $${values.length}`);
  }
  if (sets.length === 0) return;
  await db.query(`UPDATE card_types SET ${sets.join(", ")} WHERE id = $1`, values);
}

export async function deleteCardType(id: string) {
  await db.query(`DELETE FROM card_types WHERE id = $1`, [id]);
}
