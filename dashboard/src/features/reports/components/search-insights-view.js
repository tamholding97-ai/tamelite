"use client";

import { useFormatter, useTranslations } from "next-intl";
import { AlertCircle, SearchX, TrendingUp } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { Table, Td, Th } from "@/components/ui/table";
import { useErrorMessage } from "@/hooks/use-error-message";
import { useSearchInsights } from "../hooks/use-search-insights";
import { usePeriod } from "./period-picker";
import { When } from "./usage-bits";

/**
 * Reports › Search Insights: what members search for in the app, and above all what they look for and
 * don't find: the partners and categories to sign next.
 */
export function SearchInsightsView() {
  const t = useTranslations("reports.searches");
  const tc = useTranslations("common");
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  const [period, picker] = usePeriod("searches");
  const { data, isPending, isError, error, refetch } = useSearchInsights(period);
  const n = (v) => format.number(v);

  const stat = (label, value, hint) => (
    <div className="border-line bg-surface rounded-xl border px-4 py-3">
      <p className="text-muted text-[12px] font-medium tracking-wide uppercase">{label}</p>
      <p className="text-ink mt-1 text-xl font-bold tabular-nums">{value}</p>
      {hint && <p className="text-muted text-[12px]">{hint}</p>}
    </div>
  );

  const terms = (items, { withResults }) => (
    <Table>
      <thead>
        <tr>
          <Th>{t("columns.search")}</Th>
          <Th className="text-end">{t("columns.searches")}</Th>
          <Th className="text-end">{t("columns.members")}</Th>
          {withResults && <Th className="text-end">{t("columns.results")}</Th>}
          <Th>{t("columns.last")}</Th>
        </tr>
      </thead>
      <tbody>
        {items.map((item) => (
          <tr key={item.query}>
            <Td className="font-medium" dir="auto">
              {item.query}
            </Td>
            <Td className="text-end tabular-nums">{n(item.searches)}</Td>
            <Td className="text-end tabular-nums">{n(item.members)}</Td>
            {withResults && <Td className={item.results === 0 ? "text-danger text-end tabular-nums" : "text-end tabular-nums"}>{n(item.results ?? 0)}</Td>}
            <Td className="text-[13px]">
              <When iso={item.lastAt} />
            </Td>
          </tr>
        ))}
      </tbody>
    </Table>
  );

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
          <StateMessage
            icon={AlertCircle}
            title={t("loadFailed")}
            description={errorMessage(error)}
            action={
              <Button variant="secondary" onClick={() => refetch()}>
                {tc("retry")}
              </Button>
            }
          />
        </Panel>
      ) : (
        <div className="flex flex-col gap-5">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {stat(t("totals.searches"), n(data.totals.searches), t("totals.terms", { count: data.totals.terms }))}
            {stat(t("totals.members"), n(data.totals.members))}
            {stat(
              t("totals.noResults"),
              n(data.totals.noResultSearches),
              data.totals.searches ? t("totals.share", { share: format.number(data.totals.noResultSearches / data.totals.searches, { style: "percent", maximumFractionDigits: 0 }) }) : null,
            )}
            {stat(t("totals.noResultTerms"), n(data.totals.noResultTerms))}
          </div>

          <Panel className="overflow-hidden">
            <PanelHeader title={t("noResults.title")} description={t("noResults.description")} />
            {data.noResults.length ? terms(data.noResults, { withResults: false }) : <StateMessage icon={SearchX} title={t("noResults.empty")} />}
          </Panel>

          <Panel className="overflow-hidden">
            <PanelHeader title={t("top.title")} description={t("top.description")} />
            {data.top.length ? terms(data.top, { withResults: true }) : <StateMessage icon={TrendingUp} title={t("top.empty")} />}
          </Panel>
          <p className="text-muted text-xs">{t("footnote")}</p>
        </div>
      )}
    </>
  );
}
