import type { Locale } from "@/config/constants";
import { AppError } from "@/lib/errors";
import { localized } from "@/lib/locale";
import { listActivePlans, listCategoryRows, memberCategoryUsage, memberPlan, type CategoryRow } from "./categories.repository";

// Categories in the app: the active tree, each category marked locked or not for the member's plan
// (locked ones stay visible with the plans that include them, for an upgrade prompt), and each
// member's most-used categories first — at every level (a parent counts everything under it), and
// as "For you" at the top.

const FOR_YOU = 6;

export interface AppCategory {
  id: string;
  name: string;
  description: string;
  icon: string;
  /** The member's plan doesn't include it: show a lock and `availableOn` */
  isLocked: boolean;
  /** The plans that include it */
  availableOn: { key: string; name: string }[];
  /** How often this member opened it in the last 90 days */
  opens: number;
  children: AppCategory[];
}

/** The shown tree (active, with every parent active) with each category's effective plans. */
export async function loadTree() {
  const [rows, plans] = await Promise.all([listCategoryRows(), listActivePlans()]);
  const byId = new Map(rows.map((r) => [r.id, r]));
  const all = plans.map((p) => p.key);
  const effective = new Map<string, string[]>();
  const shown = new Map<string, boolean>();
  const resolve = (row: CategoryRow): void => {
    if (effective.has(row.id)) return;
    const parent = row.parent_id ? byId.get(row.parent_id) : undefined;
    if (parent) resolve(parent);
    const parentPlans = parent ? effective.get(parent.id)! : all;
    effective.set(row.id, row.restricted ? parentPlans.filter((k) => row.card_types.includes(k)) : parentPlans);
    shown.set(row.id, row.is_active && (parent ? shown.get(parent.id)! : true));
  };
  rows.forEach(resolve);
  return { rows, byId, plans, effective, shown };
}

export async function getMemberCategories(memberId: string, locale: Locale) {
  const [{ rows, byId, plans, effective, shown }, usage, plan] = await Promise.all([
    loadTree(),
    memberCategoryUsage(memberId),
    memberPlan(memberId),
  ]);
  const opens = new Map(usage.map((u) => [u.category_id, u.opens]));
  const lastOpened = new Map(usage.map((u) => [u.category_id, u.last_opened.getTime()]));
  const planName = new Map(plans.map((p) => [p.key, localized(p as unknown as Record<string, unknown>, "name", locale)]));

  const present = (row: CategoryRow): AppCategory => {
    const r = row as unknown as Record<string, unknown>;
    const keys = effective.get(row.id)!;
    return {
      id: row.id,
      name: localized(r, "name", locale),
      description: localized(r, "description", locale),
      icon: row.icon,
      isLocked: !plan || !keys.includes(plan),
      availableOn: keys.map((key) => ({ key, name: planName.get(key) ?? key })),
      opens: opens.get(row.id) ?? 0,
      children: [],
    };
  };
  const visible = rows.filter((r) => shown.get(r.id));

  // A category's weight = its own opens + everything under it, so the parent of what a member
  // uses most also comes first (and the last time anything in it was opened)
  const total = new Map<string, number>();
  const latest = new Map<string, number>();
  const weigh = (row: CategoryRow): [number, number] => {
    if (total.has(row.id)) return [total.get(row.id)!, latest.get(row.id)!];
    let sum = opens.get(row.id) ?? 0;
    let last = lastOpened.get(row.id) ?? 0;
    for (const child of visible.filter((r) => r.parent_id === row.id)) {
      const [childSum, childLast] = weigh(child);
      sum += childSum;
      last = Math.max(last, childLast);
    }
    total.set(row.id, sum);
    latest.set(row.id, last);
    return [sum, last];
  };
  visible.forEach(weigh);

  // Most used first (then most recently used), then the order set in the dashboard
  const byUse = (a: CategoryRow, b: CategoryRow) =>
    (total.get(b.id) ?? 0) - (total.get(a.id) ?? 0) ||
    (latest.get(b.id) ?? 0) - (latest.get(a.id) ?? 0) ||
    a.sort_order - b.sort_order ||
    a.name_en.localeCompare(b.name_en);
  // "For you" ranks by each category's own opens
  const byOwnUse = (a: CategoryRow, b: CategoryRow) =>
    (opens.get(b.id) ?? 0) - (opens.get(a.id) ?? 0) || (lastOpened.get(b.id) ?? 0) - (lastOpened.get(a.id) ?? 0) || a.sort_order - b.sort_order;
  const build = (parentId: string | null): AppCategory[] =>
    visible
      .filter((r) => r.parent_id === parentId)
      .sort(byUse)
      .map((row) => ({ ...present(row), children: build(row.id) }));

  const pathOf = (row: CategoryRow): string[] => {
    const parent = row.parent_id ? byId.get(row.parent_id) : undefined;
    return [...(parent ? pathOf(parent) : []), localized(row as unknown as Record<string, unknown>, "name", locale)];
  };
  // "For you": the categories this member opens most, at any level, that they can use
  const forYou = visible
    .filter((r) => (opens.get(r.id) ?? 0) > 0)
    .map((row) => ({ row, item: present(row) }))
    .filter(({ item }) => !item.isLocked)
    .sort((a, b) => byOwnUse(a.row, b.row))
    .slice(0, FOR_YOU)
    .map(({ row, item }) => ({ ...item, path: pathOf(row) }));

  return { forYou, categories: build(null) };
}

/** An active category (for recording an open). */
export async function assertShownCategory(categoryId: string) {
  const { shown } = await loadTree();
  if (!shown.get(categoryId)) throw new AppError("CATEGORY_NOT_FOUND", "This category isn't available");
}
