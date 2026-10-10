import { env } from "@/config/env";

// A short-lived cache in this process's memory for answers that are the same for every member (the
// category tree, which categories have offers, trending...). The API runs as one process, so memory is
// enough; with several instances each keeps its own copy. A change made in the dashboard shows in the
// app within the cache time (CATALOG_CACHE_SECONDS; 0 turns it off, e.g. for the end-to-end tests).
// The pending answer is kept, so requests arriving while it loads share one query.

const entries = new Map<string, { value: Promise<unknown>; expiresAt: number }>();

/** The catalog's cache time in ms (the category tree, live offers' categories, trending settings). */
export const catalogTtl = () => env().CATALOG_CACHE_SECONDS * 1000;
/** Counts over the last weeks of everyone's usage change slowly: kept 10 times as long. */
export const usageTtl = () => catalogTtl() * 10;

export function cached<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
  if (ttlMs <= 0) return load();
  const now = Date.now();
  const hit = entries.get(key);
  if (hit && hit.expiresAt > now) return hit.value as Promise<T>;
  const value = load();
  entries.set(key, { value, expiresAt: now + ttlMs });
  // A failed load isn't kept: the next request tries again
  value.catch(() => {
    if (entries.get(key)?.value === value) entries.delete(key);
  });
  return value;
}
