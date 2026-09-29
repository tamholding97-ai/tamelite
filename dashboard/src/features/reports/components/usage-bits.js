"use client";

import { useFormatter, useNow } from "next-intl";

/** A small horizontal bar for a share (0–100). */
export function ShareBar({ value }) {
  const format = useFormatter();
  return (
    <div className="flex items-center gap-2">
      <div className="bg-line/60 h-1.5 w-20 overflow-hidden rounded-full" aria-hidden>
        <div className="bg-brand h-full rounded-full" style={{ width: `${Math.min(100, Math.max(0, value))}%` }} />
      </div>
      <span className="text-muted w-12 text-xs tabular-nums">{format.number(value / 100, { style: "percent", maximumFractionDigits: 1 })}</span>
    </div>
  );
}

/** "3 hours ago", with the exact time on hover; "—" when never. */
export function When({ iso }) {
  const format = useFormatter();
  const now = useNow({ updateInterval: 60_000 });
  if (!iso) return <span className="text-muted">—</span>;
  const date = new Date(iso);
  return (
    <time dateTime={iso} title={format.dateTime(date, { dateStyle: "medium", timeStyle: "short" })} className="whitespace-nowrap">
      {format.relativeTime(date, now)}
    </time>
  );
}

/** "Wellness › Spas" */
export function PathText({ path, className }) {
  return <span className={className}>{path.join(" › ")}</span>;
}
