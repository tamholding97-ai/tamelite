"use client";

import { useState } from "react";
import { useFormatter, useNow, useTranslations } from "next-intl";
import { AlertCircle, MapPinOff, Receipt } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Select } from "@/components/ui/input";
import { Pagination, usePagination } from "@/components/ui/pagination";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { Table, Td, Th } from "@/components/ui/table";
import { useErrorMessage } from "@/hooks/use-error-message";
import { Link } from "@/i18n/navigation";
import { useCardTypes } from "@/features/card-types/hooks/use-card-types";
import { usePartnerOptions } from "@/features/partners/hooks/use-partners";
import { reportsService } from "@/services/reports.service";
import { useOfferUse, useOfferUseList } from "../hooks/use-reports";
import { usePeriod } from "./period-picker";
import { CsvButton, DailyChart, downloadCsv, Heatmap, StatTile } from "./report-bits";

const SOURCES = ["app_qr", "card_qr", "code"];

/**
 * Reports › Offer Use: the offers members used in a period: when (per day, weekday x hour), where
 * (partner, branch, popular location), who (card type), how (app QR, card QR, code; staff), uses far
 * from the branch, and every use. Filter by partner, card type and how; download as Excel/CSV.
 */
export function OfferUseView() {
  const t = useTranslations("reports.offerUse");
  const tc = useTranslations("common");
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  const [period, picker] = usePeriod("offer-use");
  const [filters, setFilters] = useState({ partnerId: "", cardType: "", source: "" });
  const { data: partners = [] } = usePartnerOptions();
  const { data: cardTypes = [] } = useCardTypes();
  const query = { ...period, partnerId: filters.partnerId || undefined, cardType: filters.cardType || undefined, source: filters.source || undefined };
  const { data, isPending, isError, error, refetch } = useOfferUse(query);
  const n = (v) => format.number(v);
  const qar = (v) => format.number(v, { style: "currency", currency: "QAR", maximumFractionDigits: 0 });
  const how = (s) => (s ? t(`sources.${s}`) : "—");
  const set = (key) => (e) => setFilters((f) => ({ ...f, [key]: e.target.value }));

  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <div className="flex flex-wrap items-end gap-3">
        {picker}
        <div className="mb-4 flex flex-wrap items-end gap-3">
          <Field label={t("filters.partner")} htmlFor="ou-partner">
            <Select id="ou-partner" value={filters.partnerId} onChange={set("partnerId")} className="w-auto min-w-48">
              <option value="">{t("filters.allPartners")}</option>
              {partners.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("filters.cardType")} htmlFor="ou-card">
            <Select id="ou-card" value={filters.cardType} onChange={set("cardType")} className="w-auto min-w-36">
              <option value="">{t("filters.allCardTypes")}</option>
              {cardTypes.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("filters.how")} htmlFor="ou-how">
            <Select id="ou-how" value={filters.source} onChange={set("source")} className="w-auto min-w-36">
              <option value="">{t("filters.allWays")}</option>
              {SOURCES.map((s) => (
                <option key={s} value={s}>
                  {how(s)}
                </option>
              ))}
            </Select>
          </Field>
        </div>
      </div>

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
            <StatTile label={t("totals.uses")} value={n(data.totals.count)} current={data.totals.count} previous={data.totals.previousCount} />
            <StatTile label={t("totals.members")} value={n(data.totals.members)} />
            <StatTile label={t("totals.saved")} value={qar(data.totals.savings)} />
            <StatTile label={t("totals.average")} value={qar(data.totals.averageSaving)} />
          </div>

          <div className="grid gap-5 xl:grid-cols-2">
            <Panel className="p-5">
              <h2 className="text-ink mb-3 text-[15px] font-semibold">{t("perDay")}</h2>
              <DailyChart data={data.daily} dataKey="count" label={t("totals.uses")} />
            </Panel>
            <Panel className="p-5">
              <h2 className="text-ink mb-3 text-[15px] font-semibold">{t("when")}</h2>
              <Heatmap data={data.heatmap} />
            </Panel>
          </div>

          <div className="grid gap-5 xl:grid-cols-2">
            <RankTable title={t("by.partner")} rows={data.byPartner} name={(r) => <Link href={`/partners/${r.id}`} className="hover:text-brand hover:underline">{r.name}</Link>} csv="offer-use-partners" />
            <RankTable title={t("by.location")} rows={data.byLocation} name={(r) => (r.id ? <Link href={`/reports/locations/${r.id}`} className="hover:text-brand hover:underline">{r.name}</Link> : <span className="text-muted">{t("noLocation")}</span>)} csv="offer-use-locations" />
            <RankTable title={t("by.branch")} rows={data.byBranch} name={(r) => <>{r.name ?? "—"}<span className="text-muted block text-[12px]">{r.partner}</span></>} csv="offer-use-branches" />
            <RankTable title={t("by.offer")} rows={data.byOffer} name={(r) => <><Link href={`/offers/${r.id}`} className="hover:text-brand hover:underline">{r.name}</Link><span className="text-muted block text-[12px]">{r.partner}</span></>} csv="offer-use-offers" />
            <RankTable title={t("by.cardType")} rows={data.byCardType} name={(r) => r.name ?? r.id ?? "—"} csv="offer-use-card-types" />
            <RankTable title={t("by.how")} rows={data.bySource} name={(r) => how(r.id)} csv="offer-use-how" />
            <RankTable title={t("by.staff")} rows={data.byStaff} name={(r) => (r.id ? <>{r.name}<span className="text-muted block text-[12px]">{r.partner}</span></> : <span className="text-muted">{t("noStaff")}</span>)} csv="offer-use-staff" />
            <FarUses rows={data.far} metres={data.farMetres} />
          </div>

          {/* A new filter starts the list again from page 1 */}
          <UseList key={JSON.stringify(query)} query={query} />
        </div>
      )}
    </>
  );
}

// A ranking shows its top rows until "Show all" (so short and long ones sit well side by side)
const TOP_ROWS = 8;

/** A ranking: name, uses, members, saved (with a share bar on uses), downloadable. */
function RankTable({ title, rows, name, csv }) {
  const t = useTranslations("reports.offerUse");
  const format = useFormatter();
  const [all, setAll] = useState(false);
  const shown = all ? rows : rows.slice(0, TOP_ROWS);
  const peak = Math.max(1, ...rows.map((r) => r.count));
  const plain = (r) => [r.name ?? "", r.partner ?? "", r.count, r.members, r.savings];
  return (
    <Panel className="overflow-hidden">
      <PanelHeader
        title={title}
        actions={rows.length > 0 && <CsvButton onDownload={() => downloadCsv(`${csv}.csv`, [t("columns.name"), t("columns.partner"), t("columns.uses"), t("columns.members"), t("columns.saved")], rows.map(plain))} />}
      />
      {rows.length === 0 ? (
        <p className="text-muted px-5 py-4 text-sm">{t("empty")}</p>
      ) : (
        <Table>
          <thead>
            <tr>
              <Th>{t("columns.name")}</Th>
              <Th>{t("columns.uses")}</Th>
              <Th className="text-end">{t("columns.members")}</Th>
              <Th className="text-end">{t("columns.saved")}</Th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r, i) => (
              <tr key={r.id ?? `none-${i}`}>
                <Td className="font-medium">{name(r)}</Td>
                <Td>
                  <span className="flex items-center gap-2">
                    <span className="bg-line/60 h-1.5 w-16 overflow-hidden rounded-full" aria-hidden>
                      <span className="bg-brand block h-full rounded-full" style={{ width: `${(r.count / peak) * 100}%` }} />
                    </span>
                    <span className="tabular-nums">{format.number(r.count)}</span>
                  </span>
                </Td>
                <Td className="text-end tabular-nums">{format.number(r.members)}</Td>
                <Td className="text-end tabular-nums">{format.number(r.savings, { style: "currency", currency: "QAR", maximumFractionDigits: 0 })}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
      {rows.length > TOP_ROWS && (
        <button type="button" onClick={() => setAll((a) => !a)} className="text-brand border-line w-full cursor-pointer border-t px-5 py-2.5 text-[13px] font-semibold hover:underline">
          {all ? t("showTop", { count: TOP_ROWS }) : t("showAll", { count: rows.length })}
        </button>
      )}
    </Panel>
  );
}

/** Uses where the member was far from the branch: worth a look. */
function FarUses({ rows, metres }) {
  const t = useTranslations("reports.offerUse");
  const format = useFormatter();
  const now = useNow({ updateInterval: 60_000 });
  return (
    <Panel className="overflow-hidden">
      <div className="border-line border-b px-5 py-4">
        <h2 className="text-ink text-[15px] font-semibold">{t("far.title")}</h2>
        <p className="text-muted mt-0.5 text-sm">{t("far.description", { km: format.number(metres / 1000) })}</p>
      </div>
      {rows.length === 0 ? (
        <StateMessage icon={MapPinOff} title={t("far.none")} />
      ) : (
        <Table>
          <thead>
            <tr>
              <Th>{t("columns.member")}</Th>
              <Th>{t("columns.where")}</Th>
              <Th className="text-end">{t("columns.distance")}</Th>
              <Th>{t("columns.when")}</Th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <Td className="font-medium">
                  <Link href={`/members/${r.member.id}`} className="hover:text-brand hover:underline">
                    {r.member.name}
                  </Link>
                </Td>
                <Td className="text-[13px]">
                  {r.partner}
                  {r.branch ? ` · ${r.branch}` : ""}
                </Td>
                <Td className="text-warning text-end font-medium tabular-nums">{t("km", { km: format.number(r.distanceM / 1000, { maximumFractionDigits: 1 }) })}</Td>
                <Td className="text-muted text-[13px] whitespace-nowrap">{format.relativeTime(new Date(r.at), now)}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </Panel>
  );
}

/** Every use in the period (with the filters), newest first; the whole list downloads as CSV. */
function UseList({ query }) {
  const t = useTranslations("reports.offerUse");
  const format = useFormatter();
  const { page, setPage, pageSize, setPageSize } = usePagination("offer-use");
  const { data, isPending } = useOfferUseList({ ...query, page, pageSize });
  const when = (v) => format.dateTime(new Date(v), { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Qatar" });
  return (
    <Panel className="overflow-hidden">
      <PanelHeader title={t("list.title")} description={t("list.description")} actions={<CsvButton onDownload={() => reportsService.offerUseExport(query)} />} />
      {isPending ? (
        <div className="grid h-32 place-items-center">
          <Spinner />
        </div>
      ) : data.items.length === 0 ? (
        <StateMessage icon={Receipt} title={t("empty")} />
      ) : (
        <>
          <Table dense className="min-w-[1100px]">
            <thead>
              <tr>
                <Th>{t("columns.when")}</Th>
                <Th>{t("columns.member")}</Th>
                <Th>{t("columns.offer")}</Th>
                <Th>{t("columns.where")}</Th>
                <Th>{t("columns.location")}</Th>
                <Th>{t("columns.how")}</Th>
                <Th className="text-end">{t("columns.saved")}</Th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((r) => (
                <tr key={r.id}>
                  <Td className="text-[13px] whitespace-nowrap">{when(r.at)}</Td>
                  <Td>
                    <Link href={`/members/${r.member.id}`} className="hover:text-brand font-medium hover:underline">
                      {r.member.name}
                    </Link>
                    {r.cardType && <span className="text-muted block text-[12px]">{r.cardType.name}</span>}
                  </Td>
                  <Td className="max-w-64">
                    <Link href={`/offers/${r.offer.id}`} className="hover:text-brand line-clamp-2 hover:underline">
                      {r.offer.title}
                    </Link>
                  </Td>
                  <Td className="text-[13px]">
                    <Link href={`/partners/${r.partner.id}`} className="hover:text-brand hover:underline">
                      {r.partner.name}
                    </Link>
                    {r.branch && <span className="text-muted block">{r.branch.name}</span>}
                  </Td>
                  <Td className="text-[13px]">{r.location ?? <span className="text-muted">—</span>}</Td>
                  <Td className="text-[13px]">
                    {t(`sources.${r.source}`)}
                    {r.staff && <span className="text-muted block">{r.staff}</span>}
                  </Td>
                  <Td className="text-success text-end font-medium tabular-nums">{r.savings === null ? "—" : format.number(r.savings, { style: "currency", currency: "QAR", maximumFractionDigits: 2 })}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
          <Pagination page={page} pageSize={pageSize} total={data.total} onPageChange={setPage} onPageSizeChange={setPageSize} />
        </>
      )}
    </Panel>
  );
}
