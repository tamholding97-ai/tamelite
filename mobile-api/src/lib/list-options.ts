import { z } from "zod";
import type { Locale } from "@/config/constants";
import { AppError } from "@/lib/errors";

// Sorting and filtering the catalog lists (partners, branches, offers, categories), the same way
// everywhere:
//   ?sort=default | asc | desc | nearby | popular
//     default  "Recommended": distance, popularity and the best deals blended (lib/recommend)
//     asc/desc by name (A-Z / Z-A, in the member's language)
//     nearby   nearest first: needs lat / lng
//     popular  most opened and searched by all members in the last 90 days
//   ?new=true      only what was added in the last NEW_DAYS days
//   ?openNow=true  only places open right now (opening hours, Qatar time); unknown hours are left out

export const NEW_DAYS = 30;
export const SORTS = ["default", "asc", "desc", "nearby", "popular"] as const;
export type Sort = (typeof SORTS)[number];

const blankToUndefined = (v: unknown) => (v === "" || v === null ? undefined : v);
const flag = z.preprocess(blankToUndefined, z.enum(["true", "false", "1", "0"]).optional()).transform((v) => v === "true" || v === "1");

export const listOptionsQuery = z.object({
  sort: z.preprocess(blankToUndefined, z.enum(SORTS).default("default")),
  new: flag,
  openNow: flag,
});

export interface ListOptions {
  sort: Sort;
  onlyNew: boolean;
  openNow: boolean;
}

/** The parsed options; `nearby` needs the member's location. */
export function listOptions(query: z.infer<typeof listOptionsQuery>, near: { lat: number; lng: number } | null): ListOptions {
  if (query.sort === "nearby" && !near) throw new AppError("VALIDATION_ERROR", "Send lat and lng to sort by nearby");
  return { sort: query.sort, onlyNew: query.new, openNow: query.openNow };
}

/** Filters then sorts (a copy); ties keep the given order. */
export function applyListOptions<T>(
  items: T[],
  options: ListOptions,
  locale: Locale,
  get: {
    name: (item: T) => string;
    isNew: (item: T) => boolean;
    isOpenNow: (item: T) => boolean | null;
    distanceKm: (item: T) => number | null;
    popularity: (item: T) => number;
    /** The "Recommended" score (0-1) for `default` */
    recommended: (item: T) => number;
  },
) {
  let list = items.filter((item) => (!options.onlyNew || get.isNew(item)) && (!options.openNow || get.isOpenNow(item) === true));
  const byName = (a: T, b: T) => get.name(a).localeCompare(get.name(b), locale, { sensitivity: "base" });
  if (options.sort === "default") list = list.sort((a, b) => get.recommended(b) - get.recommended(a));
  else if (options.sort === "asc") list = list.sort(byName);
  else if (options.sort === "desc") list = list.sort((a, b) => byName(b, a));
  else if (options.sort === "nearby") list = list.sort((a, b) => (get.distanceKm(a) ?? Infinity) - (get.distanceKm(b) ?? Infinity));
  else if (options.sort === "popular") list = list.sort((a, b) => get.popularity(b) - get.popularity(a) || byName(a, b));
  return list;
}

/** One page of an already ordered list. */
export function pageOf<T>(list: T[], page: number, pageSize: number) {
  return { items: list.slice((page - 1) * pageSize, page * pageSize), total: list.length, page, pageSize, hasMore: page * pageSize < list.length };
}

// The choices to show in the app's sort / filter menus, in the member's language, with the one in
// use marked, so the app builds them from the answer (and new choices appear without an app update).
const SORT_LABELS: Record<Sort, Record<Locale, string>> = {
  default: { en: "Recommended", ar: "المقترحة" },
  nearby: { en: "Nearby", ar: "الأقرب" },
  popular: { en: "Popular", ar: "الأكثر شيوعًا" },
  asc: { en: "Name (A–Z)", ar: "الاسم (أ–ي)" },
  desc: { en: "Name (Z–A)", ar: "الاسم (ي–أ)" },
};
export type Filter = "new" | "openNow";
const FILTER_LABELS: Record<Filter, Record<Locale, string>> = {
  new: { en: "New", ar: "جديد" },
  openNow: { en: "Open now", ar: "مفتوح الآن" },
};

/**
 * `sortOptions`: [{ key, label, selected, needsLocation }] (send the key as ?sort=; nearby needs
 * lat / lng). `filterOptions`: [{ key, label, selected }] (send ?<key>=true).
 */
export function optionLists(locale: Locale, options: ListOptions, filters: Filter[]) {
  const order: Sort[] = ["default", "nearby", "popular", "asc", "desc"];
  return {
    sortOptions: order.map((key) => ({ key, label: SORT_LABELS[key][locale], selected: options.sort === key, needsLocation: key === "nearby" })),
    filterOptions: filters.map((key) => ({
      key,
      label: FILTER_LABELS[key][locale],
      selected: key === "new" ? options.onlyNew : options.openNow,
    })),
  };
}
