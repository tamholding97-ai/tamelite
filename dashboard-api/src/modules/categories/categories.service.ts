import type { Locale } from "@/config/constants";
import { withTransaction } from "@/lib/db";
import { DEFAULT_ICON, iconSvg, isIconKey, listIcons, pickIcon } from "@/lib/category-icons";
import { AppError } from "@/lib/errors";
import { sameName } from "@/lib/names";
import { picturesFor } from "@/modules/attachments/attachments.service";
import { isUuid } from "@/utils/validation";
import {
  insertCategory,
  listActiveCardTypes,
  listCategoryRows,
  lockCategories,
  moveToEnd,
  setCategoryCardTypes,
  setSortOrders,
  topScreens,
  updateCategory,
  updateIcons,
  type CategoryRow,
} from "./categories.repository";
import type { CreateCategoryBody, UpdateCategoryBody } from "./categories.validation";

// Categories: a tree of any depth. Access follows the parent ("inherit"), or a narrower list
// ("restricted"), never wider than the parent. Nothing is deleted: "delete" = inactive.

// Two levels: main categories and their sub-categories (a sub-category has none of its own)
const MAX_DEPTH = 2;
const notFound = () => new AppError("CATEGORY_NOT_FOUND", "Category not found");

type Plan = { key: string; name_en: string; name_ar: string };

/** Each category's effective plans (keys) and whether it's shown (it and all its parents active). */
export function resolveTree(rows: CategoryRow[], plans: Plan[]) {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const all = plans.map((p) => p.key);
  const effective = new Map<string, string[]>();
  const shown = new Map<string, boolean>();
  const depth = new Map<string, number>();
  const resolve = (row: CategoryRow): void => {
    if (effective.has(row.id)) return;
    const parent = row.parent_id ? byId.get(row.parent_id) : undefined;
    if (parent) resolve(parent);
    const parentPlans = parent ? effective.get(parent.id)! : all;
    effective.set(row.id, row.restricted ? parentPlans.filter((k) => row.card_types.includes(k)) : parentPlans);
    shown.set(row.id, row.is_active && (parent ? shown.get(parent.id)! : true));
    depth.set(row.id, parent ? depth.get(parent.id)! + 1 : 0);
  };
  rows.forEach(resolve);
  return { byId, effective, shown, depth };
}

/**
 * For other modules (partners, branches, offers): every category with its path in the language,
 * whether the app shows it, and its subtree (itself and everything under it).
 */
export async function categoryLookup(locale: Locale) {
  const [rows, plans] = await Promise.all([listCategoryRows(), listActiveCardTypes()]);
  const { byId, shown } = resolveTree(rows, plans);
  const children = new Map<string, CategoryRow[]>();
  for (const row of rows) if (row.parent_id) children.set(row.parent_id, [...(children.get(row.parent_id) ?? []), row]);
  const subtree = (id: string): string[] => [id, ...(children.get(id) ?? []).flatMap((c) => subtree(c.id))];
  const name = (row: CategoryRow) => (locale === "ar" ? row.name_ar : row.name_en) || row.name_en;
  const pathOf = (row: CategoryRow): string[] => {
    const parent = row.parent_id ? byId.get(row.parent_id) : undefined;
    return [...(parent ? pathOf(parent) : []), name(row)];
  };
  /** { id, name, path, isShown } or null */
  const present = (id: string | null) => {
    const row = id ? byId.get(id) : undefined;
    return row ? { id: row.id, name: name(row), path: pathOf(row), isShown: shown.get(row.id)! } : null;
  };
  return { byId, shown, subtree, present };
}

/** Depth-first order: parent, then its children in their order. */
function depthFirst(rows: CategoryRow[]) {
  const children = new Map<string | null, CategoryRow[]>();
  for (const row of rows) {
    const list = children.get(row.parent_id) ?? [];
    list.push(row);
    children.set(row.parent_id, list);
  }
  const out: CategoryRow[] = [];
  const walk = (parentId: string | null) => {
    for (const row of children.get(parentId) ?? []) {
      out.push(row);
      walk(row.id);
    }
  };
  walk(null);
  return { ordered: out, children };
}

const pickName = (row: { name_en: string; name_ar: string }, locale: Locale) => (locale === "ar" ? row.name_ar : row.name_en) || row.name_en;

/**
 * A main category's icon: the one picked in the dashboard, or (automatic) the best match for its
 * name. Sub-categories have none (they use their emoji).
 */
function iconFor(parentId: string | null, nameEn: string, nameAr: string, picked: string | null) {
  if (parentId !== null) return { iconKey: null, iconAuto: true, iconSvg: null };
  if (picked !== null && !isIconKey(picked)) throw new AppError("CATEGORY_ICON_INVALID", "Choose one of the icons");
  const key = picked ?? pickIcon(nameEn, nameAr);
  return { iconKey: key, iconAuto: picked === null, iconSvg: iconSvg(key) };
}

/** Main categories made before icons existed (or whose icon drawing changed) get theirs now. */
async function refreshIcons(rows: CategoryRow[]) {
  const stale = rows
    .filter((r) => r.parent_id === null)
    .map((r) => ({ row: r, icon: iconFor(null, r.name_en, r.name_ar, r.icon_auto ? null : r.icon_key) }))
    .filter(({ row, icon }) => row.icon_key !== icon.iconKey || row.icon_svg !== icon.iconSvg);
  if (stale.length === 0) return;
  await updateIcons(stale.map(({ row, icon }) => ({ id: row.id, ...icon })));
  for (const { row, icon } of stale) Object.assign(row, { icon_key: icon.iconKey, icon_auto: icon.iconAuto, icon_svg: icon.iconSvg });
}

/** Every icon a main category can have (GET /categories/icons). */
export function getCategoryIcons() {
  return { defaultKey: DEFAULT_ICON, icons: listIcons() };
}

export async function getCategories(locale: Locale) {
  const [rows, plans] = await Promise.all([listCategoryRows(), listActiveCardTypes()]);
  await refreshIcons(rows);
  const pictures = await picturesFor("category", rows.map((r) => r.id));
  const { byId, effective, shown, depth } = resolveTree(rows, plans);
  const { ordered, children } = depthFirst(rows);
  const planName = new Map(plans.map((p) => [p.key, pickName(p, locale)]));
  const partnersUsing = (id: string): Set<string> =>
    new Set([...(byId.get(id)?.partner_ids ?? []), ...(children.get(id) ?? []).flatMap((c) => [...partnersUsing(c.id)])]);
  const pathOf = (row: CategoryRow): string[] => {
    const parent = row.parent_id ? byId.get(row.parent_id) : undefined;
    return [...(parent ? pathOf(parent) : []), pickName(row, locale)];
  };
  return {
    plans: plans.map((p) => ({ key: p.key, name: pickName(p, locale) })),
    items: ordered.map((row) => ({
      id: row.id,
      parentId: row.parent_id,
      name: pickName(row, locale),
      description: locale === "ar" ? row.description_ar || row.description_en : row.description_en,
      nameEn: row.name_en,
      nameAr: row.name_ar,
      descriptionEn: row.description_en,
      descriptionAr: row.description_ar,
      icon: row.icon,
      /** Main categories: the SVG icon (automatic from the name unless picked) */
      iconKey: row.icon_key,
      iconAuto: row.icon_auto,
      iconSvg: row.icon_svg,
      cover: pictures.get(row.id)?.cover ?? null,
      /** Active offers directly in this category */
      offerCount: row.offer_count,
      /** Active partners using it or a sub-category of it (it can't be made inactive while any do) */
      activePartners: partnersUsing(row.id).size,
      sortOrder: row.sort_order,
      depth: depth.get(row.id)!,
      path: pathOf(row),
      isActive: row.is_active,
      /** Active and every parent active: what the app shows */
      isShown: shown.get(row.id)!,
      restricted: row.restricted,
      /** Can have sub-categories (main categories always) */
      allowsChildren: row.parent_id === null || row.allows_children,
      /** Its own list when restricted */
      cardTypes: row.card_types,
      /** Who can open it (inherited or narrowed), in plan order */
      plans: effective.get(row.id)!.map((key) => ({ key, name: planName.get(key) ?? key })),
      childCount: (children.get(row.id) ?? []).length,
      usage30d: { opens: row.opens_30d, members: row.members_30d },
    })),
  };
}

async function getCategory(id: string, locale: Locale) {
  const item = (await getCategories(locale)).items.find((c) => c.id === id);
  if (!item) throw notFound();
  return item;
}

/** Checks the parent (exists, not below `self`, depth) and that a restricted list fits inside the parent's plans. */
async function checkPlacement(input: { id?: string; parentId: string | null; restricted: boolean; cardTypes: string[] }) {
  const [rows, plans] = await Promise.all([listCategoryRows(), listActiveCardTypes()]);
  const { byId, effective, depth } = resolveTree(rows, plans);
  let parentPlans = plans.map((p) => p.key);
  if (input.parentId) {
    const parent = byId.get(input.parentId);
    if (!parent) throw new AppError("CATEGORY_PARENT_NOT_FOUND", "The parent category doesn't exist");
    // Not under itself or one of its own children
    for (let at: CategoryRow | undefined = parent; at; at = at.parent_id ? byId.get(at.parent_id) : undefined) {
      if (at.id === input.id) throw new AppError("CATEGORY_MOVE_INVALID", "A category can't go under itself or one of its children");
    }
    if (depth.get(parent.id)! + 1 >= MAX_DEPTH) {
      throw new AppError("CATEGORY_TOO_DEEP", "A sub-category can't have its own sub-categories: choose a main category");
    }
    // A main category with sub-categories can't itself become a sub-category (that would make a third level)
    if (input.id && rows.some((r) => r.parent_id === input.id)) {
      throw new AppError("CATEGORY_TOO_DEEP", "It has sub-categories, so it can't go under another category");
    }
    parentPlans = effective.get(parent.id)!;
  }
  if (input.restricted) {
    if (input.cardTypes.length === 0) throw new AppError("CATEGORY_PLANS_REQUIRED", "Choose at least one plan, or use the parent's plans");
    const outside = input.cardTypes.filter((k) => !parentPlans.includes(k));
    if (outside.length) {
      throw new AppError("CATEGORY_PLANS_OUTSIDE_PARENT", "A category can only be open to plans its parent is open to");
    }
  }
}

/** No two categories with the same name in one place: among the main categories, or under one main category. */
async function checkName(names: { en: string; ar: string }, parentId: string | null, exceptId: string | null, tx: Parameters<typeof sameName>[3]) {
  const taken = await sameName("categories", names, { exceptId, scope: "parent_id IS NOT DISTINCT FROM $4::uuid", scopeParams: [parentId] }, tx);
  if (!taken) return;
  const where = parentId ? "in this main category" : "among the main categories";
  throw new AppError("CATEGORY_NAME_TAKEN", `A category with this ${taken === "en" ? "English" : "Arabic"} name already exists ${where} (active or not)`);
}

export async function addCategory(input: CreateCategoryBody, userId: string, locale: Locale) {
  const id = await withTransaction(async (tx) => {
    await lockCategories(tx);
    await checkPlacement({ parentId: input.parentId, restricted: input.restricted, cardTypes: input.cardTypes });
    await checkName({ en: input.nameEn, ar: input.nameAr }, input.parentId, null, tx);
    // Main categories have sub-categories (sub-categories never do), and get an icon
    const newId = await insertCategory(
      {
        ...input,
        allowsChildren: input.parentId === null,
        ...iconFor(input.parentId, input.nameEn, input.nameAr, input.iconKey),
      },
      userId,
      tx,
    );
    await setCategoryCardTypes(newId, input.restricted ? input.cardTypes : [], tx);
    return newId;
  });
  return getCategory(id, locale);
}

/**
 * Edit, move (parentId), change access, or make active / inactive. Children follow automatically:
 * they stay inside their parent's plans and are hidden while a parent is inactive.
 */
export async function editCategory(id: string, changes: UpdateCategoryBody, userId: string, locale: Locale) {
  if (!isUuid(id)) throw notFound();
  await withTransaction(async (tx) => {
    await lockCategories(tx);
    const current = (await listCategoryRows(tx)).find((r) => r.id === id);
    if (!current) throw notFound();
    const parentId = changes.parentId !== undefined ? changes.parentId : current.parent_id;
    const restricted = changes.restricted ?? current.restricted;
    const cardTypes = changes.cardTypes ?? current.card_types;
    if (changes.parentId !== undefined || changes.restricted !== undefined || changes.cardTypes !== undefined) {
      await checkPlacement({ id, parentId, restricted, cardTypes });
    }
    // A new name, or a move to another parent: still unique where it ends up
    if (changes.nameEn !== undefined || changes.nameAr !== undefined || changes.parentId !== undefined) {
      await checkName({ en: changes.nameEn ?? current.name_en, ar: changes.nameAr ?? current.name_ar }, parentId, id, tx);
    }
    // "No sub-categories" only while none are active under it; a main category always can have them
    const rows = await listCategoryRows(tx);
    if (changes.allowsChildren === false && rows.some((r) => r.parent_id === id && r.is_active)) {
      throw new AppError("CATEGORY_HAS_CHILDREN", "It still has active sub-categories. Move or deactivate them first.");
    }
    // Not while an active partner (or an active branch of one) is in it or in a sub-category of it
    if (changes.isActive === false && current.is_active) {
      const under = new Set([id, ...rows.filter((r) => r.parent_id === id).map((r) => r.id)]);
      const partners = new Set(rows.filter((r) => under.has(r.id)).flatMap((r) => r.partner_ids));
      if (partners.size > 0) {
        throw new AppError("CATEGORY_IN_USE", "This category is assigned to active partners. Move them to another category first, then deactivate it.");
      }
    }
    const { cardTypes: _cardTypes, iconKey: pickedIcon, ...fields } = changes;
    fields.allowsChildren = parentId === null;
    // The icon follows the name while it's automatic; a picked one stays until changed
    const picked = pickedIcon !== undefined ? pickedIcon : current.icon_auto ? null : current.icon_key;
    const icon = iconFor(parentId, changes.nameEn ?? current.name_en, changes.nameAr ?? current.name_ar, picked);
    await updateCategory(id, { ...fields, ...icon }, userId, tx);
    if (changes.parentId !== undefined && changes.parentId !== current.parent_id) await moveToEnd(id, parentId, tx);
    if (changes.restricted !== undefined || changes.cardTypes !== undefined) {
      await setCategoryCardTypes(id, restricted ? cardTypes : [], tx);
    }
  });
  return getCategory(id, locale);
}

/** New order for one parent's children: the list must hold each of them exactly once. */
export async function reorderCategories(parentId: string | null, ids: string[], locale: Locale) {
  await withTransaction(async (tx) => {
    await lockCategories(tx);
    const siblings = (await listCategoryRows(tx)).filter((r) => r.parent_id === parentId).map((r) => r.id);
    const same = siblings.length === ids.length && new Set(ids).size === ids.length && ids.every((i) => siblings.includes(i));
    if (!same) throw new AppError("CATEGORY_REORDER_INVALID", "Send every category under this parent, once each");
    await setSortOrders(ids, tx);
  });
  return getCategories(locale);
}

export async function getTopScreens() {
  return topScreens(30, 20);
}
