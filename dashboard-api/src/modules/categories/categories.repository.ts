import { db, queryOne, queryRows, type Queryable } from "@/lib/db";

export interface CategoryRow {
  id: string;
  parent_id: string | null;
  name_en: string;
  name_ar: string;
  description_en: string;
  description_ar: string;
  icon: string;
  sort_order: number;
  is_active: boolean;
  restricted: boolean;
  allows_children: boolean;
  icon_key: string | null;
  icon_auto: boolean;
  icon_svg: string | null;
  card_types: string[];
  offer_count: number;
  /** Active partners using it: as their category, or an active branch's */
  partner_ids: string[];
  opens_30d: number;
  members_30d: number;
}

/** Every category with its own plan list and the last 30 days' usage. */
export function listCategoryRows(q: Queryable = db) {
  return queryRows<CategoryRow>(
    `SELECT c.id, c.parent_id, c.name_en, c.name_ar, c.description_en, c.description_ar, c.icon, c.sort_order,
            c.is_active, c.restricted, c.allows_children, c.icon_key, c.icon_auto, c.icon_svg,
            (SELECT count(DISTINCT pl.offer_id)::int FROM offer_places pl JOIN offers o ON o.id = pl.offer_id
             WHERE pl.category_id = c.id AND o.status = 'active') AS offer_count,
            ARRAY(SELECT p.id FROM partners p WHERE p.status = 'active' AND (p.category_id = c.id OR EXISTS (
              SELECT 1 FROM partner_branches b WHERE b.partner_id = p.id AND b.status = 'active' AND b.category_id = c.id))) AS partner_ids,
            COALESCE(ARRAY(SELECT cct.card_type_key FROM category_card_types cct WHERE cct.category_id = c.id ORDER BY 1), '{}') AS card_types,
            COALESCE(u.opens, 0)::int AS opens_30d, COALESCE(u.members, 0)::int AS members_30d
     FROM categories c
     LEFT JOIN (
       SELECT category_id, count(*) AS opens, count(DISTINCT member_id) AS members
       FROM member_usage_events
       WHERE kind = 'category' AND occurred_at > now() - interval '30 days'
       GROUP BY category_id
     ) u ON u.category_id = c.id
     ORDER BY c.sort_order, c.name_en`,
    [],
    q,
  );
}

/** Active card types, in plan order: what "every plan" means. */
export function listActiveCardTypes(q: Queryable = db) {
  return queryRows<{ key: string; name_en: string; name_ar: string }>(
    `SELECT key, name_en, name_ar FROM card_types WHERE is_active ORDER BY sort_order, name_en`,
    [],
    q,
  );
}

export async function lockCategories(q: Queryable) {
  // One change to the tree at a time (moves and reorders read the whole tree)
  await q.query(`SELECT pg_advisory_xact_lock(hashtext('categories-tree'))`);
}

export async function insertCategory(
  values: {
    parentId: string | null;
    nameEn: string;
    nameAr: string;
    descriptionEn: string;
    descriptionAr: string;
    icon: string;
    isActive: boolean;
    restricted: boolean;
    allowsChildren: boolean;
    iconKey: string | null;
    iconAuto: boolean;
    iconSvg: string | null;
  },
  userId: string,
  q: Queryable,
) {
  const row = await queryOne<{ id: string }>(
    `INSERT INTO categories (parent_id, name_en, name_ar, description_en, description_ar, icon, is_active, restricted, allows_children,
                             icon_key, icon_auto, icon_svg, created_by, updated_by, sort_order)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $10, $11, $12, $13, $9, $9,
             (SELECT COALESCE(max(sort_order), 0) + 10 FROM categories WHERE parent_id IS NOT DISTINCT FROM $1))
     RETURNING id`,
    [
      values.parentId,
      values.nameEn,
      values.nameAr,
      values.descriptionEn,
      values.descriptionAr,
      values.icon,
      values.isActive,
      values.restricted,
      userId,
      values.allowsChildren,
      values.iconKey,
      values.iconAuto,
      values.iconSvg,
    ],
    q,
  );
  return row!.id;
}

const COLUMNS: Record<string, string> = {
  parentId: "parent_id",
  nameEn: "name_en",
  nameAr: "name_ar",
  descriptionEn: "description_en",
  descriptionAr: "description_ar",
  icon: "icon",
  isActive: "is_active",
  restricted: "restricted",
  allowsChildren: "allows_children",
  iconKey: "icon_key",
  iconAuto: "icon_auto",
  iconSvg: "icon_svg",
};

export async function updateCategory(id: string, changes: Record<string, unknown>, userId: string, q: Queryable) {
  const sets: string[] = [];
  const values: unknown[] = [id, userId];
  for (const [field, value] of Object.entries(changes)) {
    if (value === undefined || !COLUMNS[field]) continue;
    values.push(value);
    sets.push(`${COLUMNS[field]} = $${values.length}`);
  }
  if (sets.length === 0) return;
  await q.query(`UPDATE categories SET ${sets.join(", ")}, updated_by = $2 WHERE id = $1`, values);
}

/** Moved under another parent: goes to the end of its new siblings. */
export async function moveToEnd(id: string, parentId: string | null, q: Queryable) {
  await q.query(
    `UPDATE categories SET sort_order = (SELECT COALESCE(max(sort_order), 0) + 10 FROM categories WHERE parent_id IS NOT DISTINCT FROM $2 AND id <> $1)
     WHERE id = $1`,
    [id, parentId],
  );
}

export async function setCategoryCardTypes(id: string, keys: string[], q: Queryable) {
  await q.query(`DELETE FROM category_card_types WHERE category_id = $1`, [id]);
  if (keys.length) {
    await q.query(`INSERT INTO category_card_types (category_id, card_type_key) SELECT $1, unnest($2::text[])`, [id, keys]);
  }
}

export async function setSortOrders(ids: string[], q: Queryable) {
  await q.query(
    `UPDATE categories c SET sort_order = o.ord * 10 FROM unnest($1::uuid[]) WITH ORDINALITY AS o(id, ord) WHERE c.id = o.id`,
    [ids],
  );
}

/** The screens members opened most in the last `days` days. */
export function topScreens(days: number, limit: number) {
  return queryRows<{ screen: string; opens: number; members: number }>(
    `SELECT screen, count(*)::int AS opens, count(DISTINCT member_id)::int AS members
     FROM member_usage_events
     WHERE kind = 'screen' AND occurred_at > now() - make_interval(days => $1)
     GROUP BY screen ORDER BY count(*) DESC, screen LIMIT $2`,
    [days, limit],
  );
}

export async function updateIcons(items: { id: string; iconKey: string | null; iconAuto: boolean; iconSvg: string | null }[], q: Queryable = db) {
  await q.query(
    `UPDATE categories c SET icon_key = i.icon_key, icon_auto = i.icon_auto, icon_svg = i.icon_svg
     FROM jsonb_to_recordset($1::jsonb) AS i(id uuid, icon_key text, icon_auto boolean, icon_svg text)
     WHERE c.id = i.id`,
    [JSON.stringify(items.map((i) => ({ id: i.id, icon_key: i.iconKey, icon_auto: i.iconAuto, icon_svg: i.iconSvg })))],
  );
}
