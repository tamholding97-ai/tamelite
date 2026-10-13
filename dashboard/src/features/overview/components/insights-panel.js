"use client";

import { useState } from "react";
import { useFormatter, useLocale, useNow, useTranslations } from "next-intl";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Activity, AlertTriangle, CalendarPlus, CalendarX, PiggyBank, RefreshCw, ShieldAlert, Users } from "lucide-react";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/cn";
import { useInsights } from "../hooks/use-overview";

const SERIES = ["active", "redemptions"];

function Tile({ icon: Icon, label, value, hint, tone = "brand" }) {
  return (
    <div className="border-line bg-surface flex items-center gap-3 rounded-xl border px-4 py-3">
      <span className={cn("grid size-9 shrink-0 place-items-center rounded-lg", tone === "warning" ? "bg-warning-soft text-warning" : "bg-brand-soft/60 text-brand")}>
        <Icon className="size-4" aria-hidden />
      </span>
      <span className="min-w-0">
        <span className="text-ink block text-lg leading-tight font-semibold tabular-nums">{value}</span>
        <span className="text-muted block text-xs">{label}</span>
        {hint && <span className="text-muted block text-[11px]">{hint}</span>}
      </span>
    </div>
  );
}

/**
 * The Overview's member insights: how many members use the app (today, 7 days, 30 days), who joined,
 * renewed or left, offers used and saved, the last 30 days day by day, this week's top categories,
 * partners and searches, and alerts worth a look.
 */
export function InsightsPanel() {
  const t = useTranslations("overview.insights");
  const format = useFormatter();
  const rtl = useLocale() === "ar";
  const now = useNow({ updateInterval: 60_000 });
  const [series, setSeries] = useState("active");
  const { data, isPending, isError } = useInsights();
  const n = (v) => format.number(v);
  const qar = (v) => format.number(v, { style: "currency", currency: "QAR", maximumFractionDigits: 0 });

  if (isPending)
    return (
      <Panel className="grid h-40 place-items-center">
        <Spinner />
      </Panel>
    );
  if (isError) return null;

  const day = (iso) => format.dateTime(new Date(`${iso}T00:00:00`), { day: "numeric", month: "short" });
  const list = (title, items, render, empty) => (
    <div>
      <h3 className="text-ink mb-2 text-sm font-semibold">{title}</h3>
      {items.length === 0 ? (
        <p className="text-muted text-[13px]">{empty}</p>
      ) : (
        <ol className="flex flex-col gap-1.5 text-[13px]">
          {items.map((item, i) => (
            <li key={item.id ?? item.query} className="flex items-center gap-2">
              <span className="text-muted w-4 text-end tabular-nums">{i + 1}</span>
              {render(item)}
            </li>
          ))}
        </ol>
      )}
    </div>
  );

  return (
    <div className="flex flex-col gap-5">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <Tile icon={Activity} label={t("activeToday")} value={n(data.active.today)} />
        <Tile icon={Users} label={t("activeWeek")} value={n(data.active.week)} hint={t("activeMonth", { count: data.active.month })} />
        <Tile icon={CalendarPlus} label={t("joined")} value={n(data.members.joined)} hint={t("last30")} />
        <Tile icon={RefreshCw} label={t("renewed")} value={n(data.members.renewed)} hint={t("last30")} />
        <Tile icon={CalendarX} label={t("ended")} value={n(data.members.ended)} hint={t("last30")} tone={data.members.ended ? "warning" : "brand"} />
        <Tile icon={PiggyBank} label={t("saved", { count: data.redemptions.count })} value={qar(data.redemptions.savings)} hint={t("last30")} />
      </div>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(300px,1fr)]">
        <Panel className="flex flex-col p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-[15px] font-bold">{t("chartTitle")}</h2>
              <p className="text-muted text-xs">{t("last30")}</p>
            </div>
            <div role="tablist" aria-label={t("chartTitle")} className="flex gap-1">
              {SERIES.map((key) => (
                <button
                  key={key}
                  role="tab"
                  aria-selected={series === key}
                  onClick={() => setSeries(key)}
                  className={cn("h-7 rounded-full px-3 text-xs font-bold transition-colors", series === key ? "bg-brand text-white" : "text-muted hover:text-ink")}
                >
                  {t(`series.${key}`)}
                </button>
              ))}
            </div>
          </div>
          <div className="mt-4 min-h-[230px] flex-1" dir="ltr">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data.daily} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="insightsFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--color-brand)" stopOpacity={0.14} />
                    <stop offset="100%" stopColor="var(--color-brand)" stopOpacity={0.01} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="4 4" stroke="var(--color-line)" />
                <XAxis
                  dataKey="day"
                  reversed={rtl}
                  tickFormatter={day}
                  tickLine={false}
                  axisLine={{ stroke: "var(--color-line)" }}
                  tick={{ fill: "var(--color-muted)", fontSize: 11 }}
                  minTickGap={24}
                />
                <YAxis
                  orientation={rtl ? "right" : "left"}
                  domain={[0, "auto"]}
                  allowDecimals={false}
                  width={40}
                  tickFormatter={(v) => format.number(v)}
                  tickLine={false}
                  axisLine={{ stroke: "var(--color-line)" }}
                  tick={{ fill: "var(--color-muted)", fontSize: 11 }}
                />
                <Tooltip
                  labelFormatter={day}
                  formatter={(v) => [format.number(v), t(`series.${series}`)]}
                  contentStyle={{ borderRadius: 10, borderColor: "var(--color-line)", fontSize: 12 }}
                />
                <Area
                  key={series}
                  type="monotone"
                  dataKey={series}
                  stroke="var(--color-brand)"
                  strokeWidth={2}
                  fill="url(#insightsFill)"
                  activeDot={{ r: 4, fill: "var(--color-brand)", stroke: "white", strokeWidth: 2 }}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Panel>

        <Panel className="flex flex-col gap-5 p-5">
          <h2 className="text-[15px] font-bold">{t("topTitle")}</h2>
          {list(
            t("topPartners"),
            data.top.partners,
            (p) => (
              <>
                <Link href={`/partners/${p.id}`} className="hover:text-brand min-w-0 flex-1 truncate hover:underline">
                  {p.name}
                </Link>
                <span className="text-muted tabular-nums">{t("opens", { count: p.opens })}</span>
              </>
            ),
            t("nothingYet"),
          )}
          {list(
            t("topCategories"),
            data.top.categories,
            (c) => (
              <>
                <Link href={`/categories/${c.id}`} className="hover:text-brand min-w-0 flex-1 truncate hover:underline">
                  {c.name}
                </Link>
                <span className="text-muted tabular-nums">{t("opens", { count: c.opens })}</span>
              </>
            ),
            t("nothingYet"),
          )}
          {list(
            t("topSearches"),
            data.top.searches,
            (s) => (
              <>
                <span className="min-w-0 flex-1 truncate" dir="auto">
                  {s.query}
                </span>
                {s.results === 0 && <span className="text-danger text-[11px] font-semibold">{t("noResults")}</span>}
                <span className="text-muted tabular-nums">{n(s.searches)}</span>
              </>
            ),
            t("nothingYet"),
          )}
          <Link href="/reports/searches" className="text-brand text-[13px] font-semibold hover:underline">
            {t("allSearches")}
          </Link>
        </Panel>
      </div>

      <Panel className="overflow-hidden">
        <PanelHeader
          title={
            <span className="inline-flex items-center gap-2">
              <ShieldAlert className="size-4" aria-hidden />
              {t("alerts.title")}
            </span>
          }
          description={t("alerts.description", data.alertRules)}
        />
        {data.alerts.length === 0 ? (
          <p className="text-muted px-5 py-4 text-sm">{t("alerts.none")}</p>
        ) : (
          <ul className="divide-line divide-y">
            {data.alerts.map((a, i) => (
              <li key={`${a.kind}-${a.member?.id ?? a.detail.account}-${i}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-5 py-3 text-sm">
                <AlertTriangle className="text-warning size-4 shrink-0" aria-hidden />
                <span className="text-ink font-medium">
                  {a.member ? (
                    <Link href={`/members/${a.member.id}`} className="hover:text-brand hover:underline">
                      {a.member.name}
                    </Link>
                  ) : (
                    <span dir="ltr">{a.detail.account}</span>
                  )}
                </span>
                <span className="text-muted min-w-0 flex-1">{t(`alerts.${a.kind}`, { ...a.detail, first: a.detail.first ?? "—", second: a.detail.second ?? "—" })}</span>
                <time className="text-muted text-[12px] whitespace-nowrap" dateTime={a.at} title={format.dateTime(new Date(a.at), { dateStyle: "medium", timeStyle: "short" })}>
                  {format.relativeTime(new Date(a.at), now)}
                </time>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}
