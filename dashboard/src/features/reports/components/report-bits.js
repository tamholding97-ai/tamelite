"use client";

import { useState } from "react";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Download, TrendingDown, TrendingUp } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useErrorMessage } from "@/hooks/use-error-message";
import { cn } from "@/lib/cn";

// Shared pieces of the usage reports.

/** A number with a label, and how it moved against the previous period (`previous`). */
export function StatTile({ label, value, previous, current, hint }) {
  const t = useTranslations("reports.bits");
  const format = useFormatter();
  const change = previous !== undefined && current !== undefined && previous > 0 ? (current - previous) / previous : null;
  return (
    <div className="border-line bg-surface rounded-xl border px-4 py-3">
      <p className="text-muted text-[12px] font-medium tracking-wide uppercase">{label}</p>
      <p className="text-ink mt-1 text-xl font-bold tabular-nums">{value}</p>
      {change !== null ? (
        <p className={cn("mt-0.5 inline-flex items-center gap-1 text-[12px] font-medium", change >= 0 ? "text-success" : "text-danger")}>
          {change >= 0 ? <TrendingUp className="size-3.5" aria-hidden /> : <TrendingDown className="size-3.5" aria-hidden />}
          {t("vsBefore", { change: format.number(change, { style: "percent", maximumFractionDigits: 0, signDisplay: "exceptZero" }) })}
        </p>
      ) : (
        hint && <p className="text-muted mt-0.5 text-[12px]">{hint}</p>
      )}
    </div>
  );
}

/** Up / down against the previous period, small (for table cells). */
export function Trend({ current, previous }) {
  const format = useFormatter();
  if (!previous) return <span className="text-muted text-[12px]">—</span>;
  const change = (current - previous) / previous;
  return (
    <span className={cn("inline-flex items-center gap-0.5 text-[12px] font-medium tabular-nums", change >= 0 ? "text-success" : "text-danger")}>
      {change >= 0 ? <TrendingUp className="size-3" aria-hidden /> : <TrendingDown className="size-3" aria-hidden />}
      {format.number(change, { style: "percent", maximumFractionDigits: 0, signDisplay: "exceptZero" })}
    </span>
  );
}

/** Bars per day ([{ day: "YYYY-MM-DD", [dataKey]: n }]). */
export function DailyChart({ data, dataKey, label }) {
  const format = useFormatter();
  const rtl = useLocale() === "ar";
  const day = (iso) => format.dateTime(new Date(`${iso}T00:00:00`), { day: "numeric", month: "short" });
  return (
    <div className="h-[220px]" dir="ltr">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="4 4" stroke="var(--color-line)" vertical={false} />
          <XAxis dataKey="day" reversed={rtl} tickFormatter={day} tickLine={false} axisLine={{ stroke: "var(--color-line)" }} tick={{ fill: "var(--color-muted)", fontSize: 11 }} minTickGap={20} />
          <YAxis orientation={rtl ? "right" : "left"} allowDecimals={false} width={36} tickLine={false} axisLine={false} tick={{ fill: "var(--color-muted)", fontSize: 11 }} />
          <Tooltip labelFormatter={day} formatter={(v) => [format.number(v), label]} cursor={{ fill: "var(--color-paper)" }} contentStyle={{ borderRadius: 10, borderColor: "var(--color-line)", fontSize: 12 }} />
          <Bar dataKey={dataKey} fill="var(--color-brand)" radius={[3, 3, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Weekday x hour, darker = busier ([{ dow: 1 (Mon) … 7, hour: 0…23, count }]); names the busiest time. */
export function Heatmap({ data }) {
  const t = useTranslations("reports.bits");
  const format = useFormatter();
  const counts = new Map(data.map((c) => [`${c.dow}-${c.hour}`, c.count]));
  const peak = Math.max(1, ...data.map((c) => c.count));
  // Monday 2026-01-05: weekday names in the page's language
  const dayName = (dow) => format.dateTime(new Date(2026, 0, 4 + dow), { weekday: "short" });
  const hourName = (h) => format.dateTime(new Date(2026, 0, 1, h), { hour: "numeric" });
  const busiest = data.reduce((best, c) => (c.count > (best?.count ?? 0) ? c : best), null);
  // The week as members see it in Qatar: Saturday first
  const order = [6, 7, 1, 2, 3, 4, 5];
  return (
    <div className="flex flex-col gap-2">
      {busiest && <p className="text-ink text-sm">{t("busiest", { day: format.dateTime(new Date(2026, 0, 4 + busiest.dow), { weekday: "long" }), hour: hourName(busiest.hour) })}</p>}
      <div className="overflow-x-auto" dir="ltr">
        <table className="border-separate border-spacing-0.5 text-[10px]">
          <thead>
            <tr>
              <th />
              {Array.from({ length: 24 }, (_, h) => (
                <th key={h} className="text-muted w-6 font-normal">
                  {h % 3 === 0 ? h : ""}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {order.map((dow) => (
              <tr key={dow}>
                <th className="text-muted pe-2 text-start font-normal whitespace-nowrap">{dayName(dow)}</th>
                {Array.from({ length: 24 }, (_, h) => {
                  const n = counts.get(`${dow}-${h}`) ?? 0;
                  return (
                    <td
                      key={h}
                      title={`${dayName(dow)} ${hourName(h)}: ${format.number(n)}`}
                      className="h-5 w-6 rounded-[3px]"
                      style={{ background: n ? `color-mix(in srgb, var(--color-brand) ${Math.round(15 + (n / peak) * 85)}%, transparent)` : "var(--color-paper)" }}
                    />
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** A CSV file from rows (Excel opens it; the BOM keeps Arabic readable). */
export function downloadCsv(filename, headers, rows) {
  const cell = (v) => {
    const s = v === null || v === undefined ? "" : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = "﻿" + [headers, ...rows].map((r) => r.map(cell).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** "Download (Excel/CSV)": runs `onDownload` (sync or async), shows a spinner and any error. */
export function CsvButton({ onDownload, size = "sm" }) {
  const t = useTranslations("reports.bits");
  const errorMessage = useErrorMessage();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      variant="secondary"
      size={size}
      loading={busy}
      onClick={async () => {
        setBusy(true);
        try {
          await onDownload();
        } catch (error) {
          toast.error(errorMessage(error));
        } finally {
          setBusy(false);
        }
      }}
    >
      <Download className="size-4" aria-hidden />
      {t("csv")}
    </Button>
  );
}
