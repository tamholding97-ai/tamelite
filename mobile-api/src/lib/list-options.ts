import { z } from "zod";
import type { Locale } from "@/config/constants";
import { AppError } from "@/lib/errors";

// Sorting and filtering the catalog lists (partners, branches, offers, categories), the same way
// everywhere:
//   ?sort=default | asc | desc | nearby | popular
//     default  the list's usual order (nearest first when lat / lng are sent)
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

/** Whether the list needs every row to be sorted / filtered before the page is cut. */
export const isPlain = (o: ListOptions) => o.sort === "default" && !o.onlyNew && !o.openNow;

/** Filters then sorts (a copy); `default` keeps the given order. */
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
  },
) {
  let list = items.filter((item) => (!options.onlyNew || get.isNew(item)) && (!options.openNow || get.isOpenNow(item) === true));
  const byName = (a: T, b: T) => get.name(a).localeCompare(get.name(b), locale, { sensitivity: "base" });
  if (options.sort === "asc") list = list.sort(byName);
  else if (options.sort === "desc") list = list.sort((a, b) => byName(b, a));
  else if (options.sort === "nearby") list = list.sort((a, b) => (get.distanceKm(a) ?? Infinity) - (get.distanceKm(b) ?? Infinity));
  else if (options.sort === "popular") list = list.sort((a, b) => get.popularity(b) - get.popularity(a) || byName(a, b));
  return list;
}

/** One page of an already ordered list. */
export function pageOf<T>(list: T[], page: number, pageSize: number) {
  return { items: list.slice((page - 1) * pageSize, page * pageSize), total: list.length, page, pageSize, hasMore: page * pageSize < list.length };
}
