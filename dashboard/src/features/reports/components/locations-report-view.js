"use client";

import { useFormatter, useTranslations } from "next-intl";
import { AlertCircle, MapPinned } from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { Table, Td, Th } from "@/components/ui/table";
import { useErrorMessage } from "@/hooks/use-error-message";
import { Link, useRouter } from "@/i18n/navigation";
import { useLocationsReport } from "../hooks/use-reports";
import { usePeriod } from "./period-picker";
import { CsvButton, downloadCsv, StatTile, Trend } from "./report-bits";

/**
 * Reports › Popular Locations: offers used at each popular location (mall, area, hotel), the most used
 * first: members, savings, the top offer and the trend on the previous period. A row opens the
 * location's report. Branches in no location are counted under "No location".
 */
export function LocationsReportView() {
  const t = useTranslations("reports.locations");
  const tc = useTranslations("common");
  const format = useFormatter();
  const router = useRouter();
  const errorMessage = useErrorMessage();
  const [period, picker] = usePeriod("locations");
  const { data, isPending, isError, error, refetch } = useLocationsReport(period);
  const n = (v) => format.number(v);
  const qar = (v) => format.number(v, { style: "currency", currency: "QAR", maximumFractionDigits: 0 });
  const name = (r) => r.name ?? t("noLocation");

  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      {picker}
      {isPending ? (
        <Panel className="grid h-48 place-items-center">
          <Spinner label={tc("loading")} />
        </Panel>
      ) : isError ? (
        <Panel>
          <StateMessage icon={AlertCircle} title={t("loadFailed")} description={errorMessage(error)} action={<Button variant="secondary" onClick={() => refetch()}>{tc("retry")}</Button>} />
        </Panel>
      ) : data.items.length === 0 ? (
        <Panel>
          <StateMessage icon={MapPinned} title={t("empty")} />
        </Panel>
      ) : (
        <div className="flex flex-col gap-5">
          <div className="grid gap-3 sm:grid-cols-3">
            <StatTile label={t("totals.uses")} value={n(data.items.reduce((s, r) => s + r.uses, 0))} current={data.items.reduce((s, r) => s + r.uses, 0)} previous={data.items.reduce((s, r) => s + r.previousUses, 0)} />
            <StatTile label={t("totals.saved")} value={qar(data.items.reduce((s, r) => s + r.savings, 0))} />
            <StatTile label={t("totals.locations")} value={n(data.items.filter((r) => r.id && r.uses > 0).length)} hint={t("totals.of", { count: data.items.filter((r) => r.id).length })} />
          </div>

          <Panel className="p-5">
            <h2 className="text-ink mb-3 text-[15px] font-semibold">{t("chartTitle")}</h2>
            <div className="h-[240px]" dir="ltr">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.items.slice(0, 10).map((r) => ({ name: name(r), uses: r.uses }))} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="4 4" stroke="var(--color-line)" vertical={false} />
                  <XAxis dataKey="name" tickLine={false} axisLine={{ stroke: "var(--color-line)" }} tick={{ fill: "var(--color-muted)", fontSize: 11 }} interval={0} />
                  <YAxis allowDecimals={false} width={36} tickLine={false} axisLine={false} tick={{ fill: "var(--color-muted)", fontSize: 11 }} />
                  <Tooltip formatter={(v) => [n(v), t("columns.uses")]} cursor={{ fill: "var(--color-paper)" }} contentStyle={{ borderRadius: 10, borderColor: "var(--color-line)", fontSize: 12 }} />
                  <Bar dataKey="uses" fill="var(--color-brand)" radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Panel>

          <Panel className="overflow-hidden">
            <PanelHeader
              title={t("rankTitle")}
              description={t("rankDescription")}
              actions={
                <CsvButton
                  onDownload={() =>
                    downloadCsv(
                      `locations-${period.dateFrom}-${period.dateTo}.csv`,
                      [t("columns.location"), t("columns.uses"), t("columns.previous"), t("columns.members"), t("columns.saved"), t("columns.topOffer"), t("columns.branches"), t("columns.liveOffers")],
                      data.items.map((r) => [name(r), r.uses, r.previousUses, r.members, r.savings, r.topOffer ? `${r.topOffer.title} (${r.topOffer.partner})` : "", r.branches, r.liveOffers]),
                    )
                  }
                />
              }
            />
            <Table className="min-w-[900px]">
              <thead>
                <tr>
                  <Th className="w-px">#</Th>
                  <Th>{t("columns.location")}</Th>
                  <Th className="text-end">{t("columns.uses")}</Th>
                  <Th>{t("columns.trend")}</Th>
                  <Th className="text-end">{t("columns.members")}</Th>
                  <Th className="text-end">{t("columns.saved")}</Th>
                  <Th>{t("columns.topOffer")}</Th>
                  <Th className="text-end">{t("columns.branches")}</Th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((r, i) => (
                  <tr key={r.id ?? "none"} onClick={() => router.push(`/reports/locations/${r.id ?? "none"}`)} className="hover:bg-paper/50 cursor-pointer">
                    <Td className="text-muted tabular-nums">{i + 1}</Td>
                    <Td className="font-medium">
                      {r.id ? r.name : <span className="text-muted">{t("noLocation")}</span>}
                      {r.isActive === false && <Badge tone="neutral" className="ms-2">{t("inactive")}</Badge>}
                    </Td>
                    <Td className="text-end font-semibold tabular-nums">{n(r.uses)}</Td>
                    <Td>
                      <Trend current={r.uses} previous={r.previousUses} />
                    </Td>
                    <Td className="text-end tabular-nums">{n(r.members)}</Td>
                    <Td className="text-end tabular-nums">{qar(r.savings)}</Td>
                    <Td className="max-w-72 text-[13px]">
                      {r.topOffer ? (
                        <>
                          <Link href={`/offers/${r.topOffer.id}`} onClick={(e) => e.stopPropagation()} className="hover:text-brand line-clamp-1 hover:underline">
                            {r.topOffer.title}
                          </Link>
                          <span className="text-muted">
                            {r.topOffer.partner} · {t("usesCount", { count: r.topOffer.uses })}
                          </span>
                        </>
                      ) : (
                        <span className="text-muted">—</span>
                      )}
                    </Td>
                    <Td className="text-end tabular-nums">{n(r.branches)}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </Panel>
          <p className="text-muted text-xs">{t("footnote")}</p>
        </div>
      )}
    </>
  );
}
