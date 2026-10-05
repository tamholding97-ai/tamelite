import { db, queryOne, queryRows, type Queryable } from "@/lib/db";
import type { BenefitRow, CardTypeRow, PriceRow } from "./card-types.types";

const SELECT = `
  SELECT ct.id, ct.key, ct.name_en, ct.name_ar, ct.tagline_en, ct.tagline_ar, ct.description_en, ct.description_ar,
         ct.price::text AS price, ct.is_free, ct.icon, ct.card_color, ct.is_popular,
         ct.is_active, ct.sort_order, ct.priority,
         (SELECT count(*)::int FROM members m WHERE m.plan = ct.key) AS member_count,
         (SELECT count(*)::int FROM card_requests cr WHERE cr.card_type = ct.key) AS request_count,
         (SELECT count(*)::int FROM members m WHERE m.plan = ct.key AND m.status = 'active') AS active_count,
         (SELECT count(*)::int FROM members m WHERE m.plan = ct.key AND m.status = 'expired') AS expired_count
  FROM card_types ct`;

export function listCardTypes({ includeInactive }: { includeInactive: boolean }) {
  return queryRows<CardTypeRow>(
    `${SELECT} ${includeInactive ? "" : "WHERE ct.is_active"} ORDER BY ct.priority, ct.name_en`,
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
  taglineEn: string;
  taglineAr: string;
  descriptionEn: string;
  descriptionAr: string;
  price: number;
  isFree: boolean;
  icon: string;
  cardColor: string;
  isPopular: boolean;
  isActive: boolean;
  sortOrder?: number;
  priority?: number;
}, q: Queryable = db) {
  const row = await queryOne<{ id: string }>(
    `INSERT INTO card_types (key, name_en, name_ar, tagline_en, tagline_ar, description_en, description_ar, price, is_free,
                             icon, card_color, is_popular, is_active, sort_order, priority)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13,
             COALESCE($14, (SELECT COALESCE(max(sort_order), 0) + 10 FROM card_types)),
             COALESCE($15, (SELECT COALESCE(max(priority), 0) + 1 FROM card_types)))
     RETURNING id`,
    [
      values.key,
      values.nameEn,
      values.nameAr,
      values.taglineEn,
      values.taglineAr,
      values.descriptionEn,
      values.descriptionAr,
      values.price,
      values.isFree,
      values.icon,
      values.cardColor,
      values.isPopular,
      values.isActive,
      values.sortOrder ?? null,
      values.priority ?? null,
    ],
    q,
  );
  return row!.id;
}

const COLUMNS: Record<string, string> = {
  nameEn: "name_en",
  nameAr: "name_ar",
  taglineEn: "tagline_en",
  taglineAr: "tagline_ar",
  descriptionEn: "description_en",
  descriptionAr: "description_ar",
  price: "price",
  isFree: "is_free",
  icon: "icon",
  cardColor: "card_color",
  isPopular: "is_popular",
  isActive: "is_active",
  sortOrder: "sort_order",
};

export async function updateCardType(id: string, changes: Record<string, unknown>, q: Queryable = db) {
  const sets: string[] = [];
  const values: unknown[] = [id];
  for (const [field, value] of Object.entries(changes)) {
    if (value === undefined || !COLUMNS[field]) continue;
    values.push(value);
    sets.push(`${COLUMNS[field]} = $${values.length}`);
  }
  if (sets.length === 0) return;
  await q.query(`UPDATE card_types SET ${sets.join(", ")} WHERE id = $1`, values);
}

/** Only one plan is marked Popular. */
export async function clearOtherPopular(id: string) {
  await db.query(`UPDATE card_types SET is_popular = false WHERE id <> $1 AND is_popular`, [id]);
}

// ---------------------------------------------------------------- prices per period

/** The active prices of these card types, in the periods' order (only active periods). */
export function listPrices(keys: string[]) {
  return queryRows<PriceRow>(
    `SELECT cp.card_type_key, cp.period_key, p.name_en AS period_name_en, p.name_ar AS period_name_ar, p.months,
            cp.price::text AS price, cp.discount_percent::text AS discount_percent
     FROM card_type_prices cp JOIN periods p ON p.key = cp.period_key
     WHERE cp.card_type_key = ANY($1) AND cp.is_active AND p.is_active
     ORDER BY p.sort_order, p.months NULLS LAST`,
    [keys],
  );
}

/**
 * Sets the whole offer of a card type: the given periods are offered with their price and discount;
 * the others are made inactive (kept, never deleted). An empty list = nothing offered (free cards).
 */
export async function replacePrices(
  key: string,
  prices: { periodKey: string; price: number; discountPercent: number }[],
  userId: string | null,
  q: Queryable,
) {
  await q.query(
    `UPDATE card_type_prices SET is_active = false, updated_by = $3
     WHERE card_type_key = $1 AND is_active AND NOT (period_key = ANY($2))`,
    [key, prices.map((p) => p.periodKey), userId],
  );
  for (const p of prices) {
    await q.query(
      `INSERT INTO card_type_prices (card_type_key, period_key, price, discount_percent, is_active, updated_by)
       VALUES ($1, $2, $3, $4, true, $5)
       ON CONFLICT (card_type_key, period_key)
       DO UPDATE SET price = EXCLUDED.price, discount_percent = EXCLUDED.discount_percent, is_active = true, updated_by = EXCLUDED.updated_by`,
      [key, p.periodKey, p.price, p.discountPercent, userId],
    );
  }
}

/** The periods that exist and can be offered (active, not the system "none"), among these keys. */
export function findOfferablePeriods(keys: string[], q: Queryable = db) {
  return queryRows<{ key: string }>(`SELECT key FROM periods WHERE key = ANY($1) AND is_active AND NOT is_system`, [keys], q);
}

/** Whether a card type is offered for this period (price active, period active). */
export async function isPeriodOffered(cardTypeKey: string, periodKey: string, q: Queryable = db) {
  const row = await queryOne<{ ok: boolean }>(
    `SELECT EXISTS (
       SELECT 1 FROM card_type_prices cp JOIN periods p ON p.key = cp.period_key
       WHERE cp.card_type_key = $1 AND cp.period_key = $2 AND cp.is_active AND p.is_active
     ) AS ok`,
    [cardTypeKey, periodKey],
    q,
  );
  return Boolean(row?.ok);
}

// ---------------------------------------------------------------- benefits

const BENEFIT = `SELECT id, card_type_key, icon, title_en, title_ar, detail_en, detail_ar, sort_order, is_active FROM card_type_benefits`;

export function listBenefits(keys: string[], includeInactive: boolean) {
  return queryRows<BenefitRow>(
    `${BENEFIT} WHERE card_type_key = ANY($1) ${includeInactive ? "" : "AND is_active"} ORDER BY sort_order, created_at`,
    [keys],
  );
}

export function findBenefit(id: string) {
  return queryOne<BenefitRow>(`${BENEFIT} WHERE id = $1`, [id]);
}

export async function insertBenefit(
  key: string,
  values: { icon: string; titleEn: string; titleAr: string; detailEn: string; detailAr: string },
  updatedBy: string,
) {
  const row = await queryOne<{ id: string }>(
    `INSERT INTO card_type_benefits (card_type_key, icon, title_en, title_ar, detail_en, detail_ar, sort_order, updated_by)
     VALUES ($1, $2, $3, $4, $5, $6,
             (SELECT COALESCE(max(sort_order), 0) + 10 FROM card_type_benefits WHERE card_type_key = $1), $7)
     RETURNING id`,
    [key, values.icon, values.titleEn, values.titleAr, values.detailEn, values.detailAr, updatedBy],
  );
  return row!.id;
}

const BENEFIT_COLUMNS: Record<string, string> = {
  icon: "icon",
  titleEn: "title_en",
  titleAr: "title_ar",
  detailEn: "detail_en",
  detailAr: "detail_ar",
  isActive: "is_active",
  sortOrder: "sort_order",
};

export async function updateBenefit(id: string, changes: Record<string, unknown>, updatedBy: string) {
  const sets: string[] = [];
  const values: unknown[] = [id, updatedBy];
  for (const [field, value] of Object.entries(changes)) {
    if (value === undefined || !BENEFIT_COLUMNS[field]) continue;
    values.push(value);
    sets.push(`${BENEFIT_COLUMNS[field]} = $${values.length}`);
  }
  if (sets.length === 0) return;
  await db.query(`UPDATE card_type_benefits SET ${sets.join(", ")}, updated_by = $2 WHERE id = $1`, values);
}

/**
 * Moves a card type to a priority (1 = the highest, at the top); the ones in between shift by one so priorities
 * stay unique and without gaps: e.g. moving VIP from 3 to 2 moves the card at 2 down to 3. A number
 * past the last makes it the last (the lowest).
 */
export async function setPriority(id: string, priority: number, q: Queryable) {
  await q.query(`SET CONSTRAINTS card_types_priority_key DEFERRED`);
  await q.query(
    `WITH cur AS (SELECT priority AS old, LEAST($2::int, (SELECT max(priority) FROM card_types)) AS new FROM card_types WHERE id = $1)
     UPDATE card_types t SET priority = CASE
         WHEN t.id = $1 THEN cur.new
         WHEN cur.new < cur.old THEN t.priority + 1
         ELSE t.priority - 1 END
     FROM cur
     WHERE t.id = $1 OR (t.priority BETWEEN LEAST(cur.old, cur.new) AND GREATEST(cur.old, cur.new) AND t.id <> $1)`,
    [id, priority],
  );
}

/**
 * The Card Types list's drag and drop / up and down: the active card types in their new order get
 * priorities 1, 2, 3... (1 = the highest, at the top); the inactive ones follow, in their current order.
 */
export async function reorderPriorities(activeIds: string[], q: Queryable) {
  await q.query(`SET CONSTRAINTS card_types_priority_key DEFERRED`);
  await q.query(
    `WITH ordered AS (
       SELECT id, row_number() OVER (ORDER BY CASE WHEN array_position($1::uuid[], id) IS NULL THEN 1 ELSE 0 END,
                                              array_position($1::uuid[], id), priority) AS n
       FROM card_types
     )
     UPDATE card_types t SET priority = o.n FROM ordered o WHERE o.id = t.id AND t.priority <> o.n`,
    [activeIds],
  );
}
