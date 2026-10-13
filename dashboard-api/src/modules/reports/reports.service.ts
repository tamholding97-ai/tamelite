import type { Locale } from "@/config/constants";
import { AppError } from "@/lib/errors";
import { isUuid, toIso } from "@/utils/validation";
import { getCategories } from "@/modules/categories/categories.service";
import {
  categoryMemberCounts,
  findMember,
  listCategoryMembers,
  listMemberUsage,
  memberCategoryCounts,
  type Period,
} from "./reports.repository";
import type { CategoryMembersQuery, MemberUsageQuery, PeriodQuery } from "./reports.validation";

// Category Usage report: how members use the categories in the app (opens reported by the app,
// server time). Read only.

const DAY = 86_400_000;
const iso = (d: Date) => d.toISOString().slice(0, 10);

/** The report's period: the dates asked for, else the last 30 days (today included). */
export function periodOf(query: PeriodQuery): Period {
  const to = query.dateTo ?? iso(new Date());
  const from = query.dateFrom ?? iso(new Date(Date.parse(`${to}T00:00:00Z`) - 29 * DAY));
  if (from > to) throw new AppError("VALIDATION_ERROR", "The start date must be before the end date");
  return { from, to };
}

const pick = (en: string | null, ar: string | null, locale: Locale) => (locale === "ar" ? ar || en : en);

/** Categories by id with their name, icon and path, for labelling. */
async function categoryIndex(locale: Locale) {
  const { items } = await getCategories(locale);
  return { items, byId: new Map(items.map((c) => [c.id, c])) };
}

/** Tab 1: members and how much they used the categories, with their top 3. */
export async function getMemberUsage(query: MemberUsageQuery, locale: Locale) {
  const period = periodOf(query);
  const { rows, total } = await listMemberUsage(period, query);
  const [counts, { byId }] = await Promise.all([memberCategoryCounts(period, rows.map((r) => r.id)), categoryIndex(locale)]);
  return {
    period,
    total,
    page: query.page,
    pageSize: query.pageSize,
    items: rows.map((r) => ({
      member: { id: r.id, name: r.name, email: r.email, phone: r.phone, status: r.status, cardTypeName: pick(r.card_type_name_en, r.card_type_name_ar, locale) },
      opens: r.opens,
      categories: r.categories,
      lastOpenedAt: toIso(r.last_opened),
      top: counts
        .filter((c) => c.member_id === r.id)
        .sort((a, b) => b.opens - a.opens || b.last_opened.getTime() - a.last_opened.getTime())
        .slice(0, 3)
        .map((c) => {
          const cat = byId.get(c.category_id);
          return { categoryId: c.category_id, name: cat?.name ?? "—", icon: cat?.icon ?? "", path: cat?.path ?? [], opens: c.opens };
        }),
    })),
  };
}

/** One member: every category they opened in the period, most first. */
export async function getMemberUsageDetail(memberId: string, query: PeriodQuery, locale: Locale) {
  if (!isUuid(memberId)) throw new AppError("MEMBER_NOT_FOUND", "Member not found");
  const member = await findMember(memberId);
  if (!member) throw new AppError("MEMBER_NOT_FOUND", "Member not found");
  const period = periodOf(query);
  const [counts, { byId }] = await Promise.all([memberCategoryCounts(period, [memberId]), categoryIndex(locale)]);
  const total = counts.reduce((n, c) => n + c.opens, 0);
  return {
    period,
    member,
    totalOpens: total,
    categories: counts
      .sort((a, b) => b.opens - a.opens || b.last_opened.getTime() - a.last_opened.getTime())
      .map((c) => {
        const cat = byId.get(c.category_id);
        return {
          categoryId: c.category_id,
          name: cat?.name ?? "—",
          icon: cat?.icon ?? "",
          path: cat?.path ?? [],
          depth: cat?.depth ?? 0,
          isShown: cat?.isShown ?? false,
          opens: c.opens,
          share: total ? Math.round((c.opens / total) * 1000) / 10 : 0,
          lastOpenedAt: toIso(c.last_opened),
        };
      }),
  };
}

/**
 * Tab 2: every category (the whole tree, depth-first) with its own opens and members, and the
 * totals including everything under it; share of all opens in the period.
 */
export async function getCategoryUsage(query: PeriodQuery, locale: Locale) {
  const period = periodOf(query);
  const [pairs, { items }] = await Promise.all([categoryMemberCounts(period), categoryIndex(locale)]);
  const own = new Map<string, { opens: number; members: Set<string>; last: number }>();
  for (const p of pairs) {
    const entry = own.get(p.category_id) ?? { opens: 0, members: new Set<string>(), last: 0 };
    entry.opens += p.opens;
    entry.members.add(p.member_id);
    entry.last = Math.max(entry.last, p.last_opened.getTime());
    own.set(p.category_id, entry);
  }
  // Totals including sub-categories (members counted once)
  const children = new Map<string | null, string[]>();
  for (const c of items) children.set(c.parentId, [...(children.get(c.parentId) ?? []), c.id]);
  const totals = new Map<string, { opens: number; members: Set<string>; last: number }>();
  const sum = (id: string): { opens: number; members: Set<string>; last: number } => {
    const cached = totals.get(id);
    if (cached) return cached;
    const mine = own.get(id);
    const acc = { opens: mine?.opens ?? 0, members: new Set(mine?.members ?? []), last: mine?.last ?? 0 };
    for (const child of children.get(id) ?? []) {
      const sub = sum(child);
      acc.opens += sub.opens;
      sub.members.forEach((m) => acc.members.add(m));
      acc.last = Math.max(acc.last, sub.last);
    }
    totals.set(id, acc);
    return acc;
  };
  const allOpens = pairs.reduce((n, p) => n + p.opens, 0);
  const allMembers = new Set(pairs.map((p) => p.member_id)).size;
  return {
    period,
    totals: { opens: allOpens, members: allMembers },
    items: items.map((c) => {
      const mine = own.get(c.id);
      const all = sum(c.id);
      return {
        id: c.id,
        parentId: c.parentId,
        depth: c.depth,
        name: c.name,
        icon: c.icon,
        path: c.path,
        isActive: c.isActive,
        isShown: c.isShown,
        childCount: c.childCount,
        opens: mine?.opens ?? 0,
        members: mine?.members.size ?? 0,
        totalOpens: all.opens,
        totalMembers: all.members.size,
        share: allOpens ? Math.round((all.opens / allOpens) * 1000) / 10 : 0,
        lastOpenedAt: all.last ? new Date(all.last).toISOString() : null,
      };
    }),
  };
}

/** The members who used a category (and everything under it) in the period, most opens first. */
export async function getCategoryMembers(categoryId: string, query: CategoryMembersQuery, locale: Locale) {
  const { items } = await categoryIndex(locale);
  const category = items.find((c) => c.id === categoryId);
  if (!category) throw new AppError("CATEGORY_NOT_FOUND", "Category not found");
  const ids = new Set([categoryId]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const c of items) {
      if (c.parentId && ids.has(c.parentId) && !ids.has(c.id)) {
        ids.add(c.id);
        grew = true;
      }
    }
  }
  const period = periodOf(query);
  const { rows, total } = await listCategoryMembers(period, [...ids], query.page, query.pageSize);
  return {
    period,
    category: { id: category.id, name: category.name, icon: category.icon, path: category.path },
    total,
    page: query.page,
    pageSize: query.pageSize,
    items: rows.map((r) => ({
      member: { id: r.id, name: r.name, email: r.email, phone: r.phone, cardTypeName: pick(r.card_type_name_en, r.card_type_name_ar, locale) },
      opens: r.opens,
      lastOpenedAt: toIso(r.last_opened),
    })),
  };
}
