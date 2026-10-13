"use client";

import { useFormatter, useTranslations } from "next-intl";
import { AlertCircle } from "lucide-react";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { Button } from "@/components/ui/button";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { Table, Td, Th } from "@/components/ui/table";
import { useErrorMessage } from "@/hooks/use-error-message";
import { Link } from "@/i18n/navigation";
import { useLocationReport } from "../hooks/use-reports";
import { usePeriod } from "./period-picker";
import { CsvButton, DailyChart, downloadCsv, Heatmap, StatTile } from "./report-bits";

/**
 * Reports › Popular Locations › one location (id "none": branches in no location): offers used there,
 * the most used first; its partners and branches; when (per day, weekday x hour); who (card type,
 * new or returning members).
 */
export function LocationReportView({ id }) {
  const t = useTranslations("reports.locations");
  const tc = useTranslations("common");
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  const [period, picker] = usePeriod("location");
  const { data, isPending, isError, error, refetch } = useLocationReport(id, period);
  const n = (v) => format.number(v);
  const qar = (v) => format.number(v, { style: "currency", currency: "QAR", maximumFractionDigits: 0 });
  const title = id === "none" ? t("noLocation") : (data?.location?.name ?? "…");
  const crumbs = [{ label: t("title"), href: "/reports/locations" }, { label: title }];

  const ranked = (heading, rows, columns, csvName) => (
    <Panel className="overflow-hidden">
      <PanelHeader
        title={heading}
        actions={rows.length > 0 && <CsvButton onDownload={() => downloadCsv(`${csvName}.csv`, columns.map(([label]) => label), rows.map((r) => columns.map(([, , plain]) => plain(r))))} />}
      />
      {rows.length === 0 ? (
        <p className="text-muted px-5 py-4 text-sm">{t("nothing")}</p>
      ) : (
        <Table>
          <thead>
            <tr>
              <Th className="w-px">#</Th>
              {columns.map(([label], i) => (
                <Th key={label} className={i ? "text-end" : undefined}>
                  {label}
                </Th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.id ?? i}>
                <Td className="text-muted tabular-nums">{i + 1}</Td>
                {columns.map(([label, cell], c) => (
                  <Td key={label} className={c ? "text-end tabular-nums" : "font-medium"}>
                    {cell(r)}
                  </Td>
                ))}
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </Panel>
  );

  return (
    <>
      <Breadcrumbs items={crumbs} label={tc("breadcrumb")} />
      <h1 className="text-ink mb-4 text-xl font-semibold">{title}</h1>
      {picker}
      {isPending ? (
        <Panel className="grid h-48 place-items-center">
          <Spinner label={tc("loading")} />
        </Panel>
      ) : isError ? (
        <Panel>
          <StateMessage icon={AlertCircle} title={t("loadFailed")} description={errorMessage(error)} action={<Button variant="secondary" onClick={() => refetch()}>{tc("retry")}</Button>} />
        </Panel>
      ) : (
        <div className="flex flex-col gap-5">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <StatTile label={t("totals.uses")} value={n(data.totals.uses)} current={data.totals.uses} previous={data.totals.previousUses} />
            <StatTile label={t("totals.members")} value={n(data.totals.members)} hint={t("totals.newReturning", { new: data.totals.newMembers, returning: data.totals.returningMembers })} />
            <StatTile label={t("totals.saved")} value={qar(data.totals.savings)} />
            <StatTile label={t("totals.here")} value={t("totals.branchesOffers", { branches: data.totals.branches, offers: data.totals.liveOffers })} />
          </div>

          <div className="grid gap-5 xl:grid-cols-2">
            <Panel className="p-5">
              <h2 className="text-ink mb-3 text-[15px] font-semibold">{t("perDay")}</h2>
              <DailyChart data={data.daily} dataKey="uses" label={t("columns.uses")} />
            </Panel>
            <Panel className="p-5">
              <h2 className="text-ink mb-3 text-[15px] font-semibold">{t("when")}</h2>
              <Heatmap data={data.heatmap} />
            </Panel>
          </div>

          {ranked(
            t("offersTitle"),
            data.offers,
            [
              [t("columns.offer"), (r) => <><Link href={`/offers/${r.id}`} className="hover:text-brand hover:underline">{r.title}</Link><span className="text-muted block text-[12px] font-normal">{r.partner}</span></>, (r) => `${r.title} (${r.partner})`],
              [t("columns.uses"), (r) => n(r.uses), (r) => r.uses],
              [t("columns.members"), (r) => n(r.members), (r) => r.members],
              [t("columns.saved"), (r) => qar(r.savings), (r) => r.savings],
            ],
            `location-offers-${period.dateFrom}-${period.dateTo}`,
          )}

          <div className="grid gap-5 xl:grid-cols-2">
            {ranked(
              t("partnersTitle"),
              data.partners,
              [
                [t("columns.partner"), (r) => <Link href={`/partners/${r.id}`} className="hover:text-brand hover:underline">{r.name}</Link>, (r) => r.name],
                [t("columns.uses"), (r) => n(r.uses), (r) => r.uses],
                [t("columns.members"), (r) => n(r.members), (r) => r.members],
                [t("columns.saved"), (r) => qar(r.savings), (r) => r.savings],
              ],
              "location-partners",
            )}
            {ranked(
              t("branchesTitle"),
              data.branches,
              [
                [t("columns.branch"), (r) => <><Link href={`/partners/${r.partnerId}/branches/${r.id}`} className="hover:text-brand hover:underline">{r.name}</Link><span className="text-muted block text-[12px] font-normal">{r.partner}</span></>, (r) => `${r.name} (${r.partner})`],
                [t("columns.uses"), (r) => n(r.uses), (r) => r.uses],
                [t("columns.members"), (r) => n(r.members), (r) => r.members],
                [t("columns.saved"), (r) => qar(r.savings), (r) => r.savings],
              ],
              "location-branches",
            )}
            {ranked(
              t("cardTypesTitle"),
              data.byCardType,
              [
                [t("columns.cardType"), (r) => r.name ?? "—", (r) => r.name],
                [t("columns.uses"), (r) => n(r.uses), (r) => r.uses],
                [t("columns.members"), (r) => n(r.members), (r) => r.members],
              ],
              "location-card-types",
            )}
          </div>
        </div>
      )}
    </>
  );
}
