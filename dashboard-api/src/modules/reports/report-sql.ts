import type { Locale } from "@/config/constants";
import type { Period } from "./reports.repository";

// Shared bits of the usage reports. Days, weekdays and hours are Qatar's (the server may run in UTC).

export const TZ = "Asia/Qatar";

/** `col` falls in the period ($from, $to: YYYY-MM-DD, both days included, Qatar time). */
export const inPeriod = (col: string, from: string, to: string) =>
  `${col} >= (${from}::date::timestamp AT TIME ZONE '${TZ}') AND ${col} < ((${to}::date + 1)::timestamp AT TIME ZONE '${TZ}')`;

/** The Qatar date of a timestamp column. */
export const qatarDay = (col: string) => `(${col} AT TIME ZONE '${TZ}')::date`;

export const pick = (en: string | null, ar: string | null, locale: Locale) => (locale === "ar" ? ar || en : en);

/** The period just before, as long (for "up / down on the previous period"). */
export function previousPeriod(period: Period): Period {
  const day = 86_400_000;
  const from = Date.parse(`${period.from}T00:00:00Z`);
  const to = Date.parse(`${period.to}T00:00:00Z`);
  const length = to - from + day;
  const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
  return { from: iso(from - length), to: iso(from - day) };
}

/** Every day of the period (YYYY-MM-DD), to fill days without rows. */
export function daysOf(period: Period) {
  const out: string[] = [];
  for (let t = Date.parse(`${period.from}T00:00:00Z`); t <= Date.parse(`${period.to}T00:00:00Z`); t += 86_400_000) out.push(new Date(t).toISOString().slice(0, 10));
  return out;
}

/** CSV text from rows (Excel opens it; a BOM keeps Arabic readable). */
export function toCsv(headers: string[], rows: (string | number | null | undefined)[][]) {
  const cell = (v: string | number | null | undefined) => {
    const s = v === null || v === undefined ? "" : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return "﻿" + [headers, ...rows].map((r) => r.map(cell).join(",")).join("\r\n");
}
