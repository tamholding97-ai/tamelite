"use client";

import { useState } from "react";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Panel } from "@/components/ui/panel";
import { cn } from "@/lib/cn";

const SERIES = ["users", "revenue"];

const toDate = (month) => {
  const [y, m] = month.split("-").map(Number);
  return new Date(y, m - 1, 1);
};

export function GrowthChart({ data }) {
  const t = useTranslations();
  const format = useFormatter();
  const rtl = useLocale() === "ar";
  const [series, setSeries] = useState("users");

  const monthLabel = (month) => format.dateTime(toDate(month), { month: "short" });
  const valueLabel = (v) =>
    series === "revenue" ? t("common.currency", { amount: format.number(v) }) : format.number(v);

  const first = toDate(data[0].month);
  const last = toDate(data[data.length - 1].month);
  const range = `${format.dateTime(first, { month: "short" })} – ${format.dateTime(last, { month: "short", year: "numeric" })}`;

  return (
    <Panel className="flex flex-col p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-[15px] font-bold">{t("overview.growth.title")}</h2>
          <p className="text-xs text-muted">{range}</p>
        </div>
        <div role="tablist" aria-label={t("overview.growth.title")} className="flex gap-1">
          {SERIES.map((key) => (
            <button
              key={key}
              role="tab"
              aria-selected={series === key}
              onClick={() => setSeries(key)}
              className={cn(
                "h-7 rounded-full px-3 text-xs font-bold transition-colors",
                series === key ? "bg-brand text-white" : "text-muted hover:text-ink",
              )}
            >
              {t(`overview.growth.${key}`)}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-4 h-[250px]" dir="ltr">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
            <defs>
              <linearGradient id="growthFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--color-brand)" stopOpacity={0.14} />
                <stop offset="100%" stopColor="var(--color-brand)" stopOpacity={0.01} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="4 4" stroke="var(--color-line)" />
            <XAxis
              dataKey="month"
              reversed={rtl}
              tickFormatter={monthLabel}
              tickLine={false}
              axisLine={{ stroke: "var(--color-line)" }}
              tick={{ fill: "var(--color-muted)", fontSize: 11 }}
              interval={0}
            />
            <YAxis
              orientation={rtl ? "right" : "left"}
              domain={[0, "auto"]}
              tickCount={5}
              width={series === "revenue" ? 52 : 44}
              tickFormatter={(v) => format.number(v)}
              tickLine={false}
              axisLine={{ stroke: "var(--color-line)" }}
              tick={{ fill: "var(--color-muted)", fontSize: 11 }}
            />
            <Tooltip
              labelFormatter={monthLabel}
              formatter={(v) => [valueLabel(v), t(`overview.growth.${series}`)]}
              contentStyle={{ borderRadius: 10, borderColor: "var(--color-line)", fontSize: 12 }}
            />
            <Area
              key={series}
              type="monotone"
              dataKey={series}
              stroke="var(--color-brand)"
              strokeWidth={2}
              fill="url(#growthFill)"
              activeDot={{ r: 4, fill: "var(--color-brand)", stroke: "white", strokeWidth: 2 }}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </Panel>
  );
}
