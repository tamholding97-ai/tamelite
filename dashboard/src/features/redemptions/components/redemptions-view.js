"use client";

import { useState } from "react";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { AlertCircle, Receipt, Search } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Pagination, usePagination } from "@/components/ui/pagination";
import { Panel } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { StatusTabs } from "@/components/ui/status-tabs";
import { Table, Td, Th } from "@/components/ui/table";
import { useErrorMessage } from "@/hooks/use-error-message";
import { useRedemptions } from "../hooks/use-redemptions";
import { RedemptionDialog } from "./redemption-dialog";
import { PartnersReport, ScansTable } from "./scan-reports";
import { formatCardNumber } from "@/lib/card-number";

export const REDEMPTION_TONE = { redeemed: "success", void: "danger", pending: "warning", expired: "neutral", failed: "danger" };

/** Every offer redeemed in the app: who, what, where, when. Attempts that didn't finish are in their own tab. */
export function RedemptionsView() {
  const t = useTranslations("redemptions");
  const tc = useTranslations("common");
  const format = useFormatter();
  const locale = useLocale();
  const errorMessage = useErrorMessage();
  const [status, setStatus] = useState("redeemed");
  const [search, setSearch] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [open, setOpen] = useState(null);
  const { page, setPage, pageSize, setPageSize } = usePagination("redemptions");
  const report = status === "scans" || status === "partners";
  const { data, isPending, isError, error, refetch } = useRedemptions({
    status: report ? "redeemed" : status,
    search: search.trim() || undefined,
    dateFrom: dateFrom || undefined,
    dateTo: dateTo || undefined,
    page,
    pageSize,
  });
  const counts = data?.counts;
  const money = (value, currency) => (value === null ? "—" : `${currency} ${format.number(value, { maximumFractionDigits: 2 })}`);
  const when = (r) => new Date(r.redeemedAt ?? r.claimedAt);
  const change = (setter) => (e) => {
    setter(e.target.value);
    setPage(1);
  };

  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <Panel>
        <div className="border-line flex flex-wrap items-center justify-between gap-3 border-b px-5 py-3">
          <StatusTabs
            label={t("statusLabel")}
            value={status}
            onChange={(next) => {
              setStatus(next);
              setPage(1);
            }}
            options={["redeemed", "void", "attempts", "scans", "partners"].map((value) => ({
              value,
              label: `${t(`tabs.${value}`)}${counts && counts[value] !== undefined ? ` (${format.number(counts[value])})` : ""}`,
            }))}
          />
          <div className="flex flex-wrap items-center gap-2">
            <label className="text-muted flex items-center gap-1.5 text-[13px]">
              {t("from")}
              <Input type="date" value={dateFrom} onChange={change(setDateFrom)} className="w-40" aria-label={t("from")} />
            </label>
            <label className="text-muted flex items-center gap-1.5 text-[13px]">
              {t("to")}
              <Input type="date" value={dateTo} onChange={change(setDateTo)} className="w-40" aria-label={t("to")} />
            </label>
            <div className="relative w-64">
              <Search className="text-muted pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2" aria-hidden />
              <Input
                type="search"
                value={search}
                onChange={change(setSearch)}
                placeholder={t("searchPlaceholder")}
                aria-label={t("searchPlaceholder")}
                className="ps-9"
              />
            </div>
          </div>
        </div>
        {status === "scans" ? (
          <ScansTable search={search.trim() || undefined} dateFrom={dateFrom || undefined} dateTo={dateTo || undefined} />
        ) : status === "partners" ? (
          <PartnersReport dateFrom={dateFrom || undefined} dateTo={dateTo || undefined} />
        ) : (
          <>
            {data && status !== "attempts" && (
              <p className="border-line text-muted border-b px-5 py-2 text-[13px]">
                {t("summary", { count: data.total, savings: money(data.totalSavings, "QAR") })}
              </p>
            )}
            {isPending ? (
              <div className="grid h-48 place-items-center">
                <Spinner label={tc("loading")} />
              </div>
            ) : isError ? (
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
            ) : data.items.length === 0 ? (
              <StateMessage icon={Receipt} title={t(`empty.${status}`)} />
            ) : (
              <>
                <Table dense className="min-w-[980px]">
                  <thead>
                    <tr>
                      <Th>{t("columns.when")}</Th>
                      <Th>{t("columns.member")}</Th>
                      <Th>{t("columns.offer")}</Th>
                      <Th>{t("columns.where")}</Th>
                      <Th className="text-end">{t("columns.savings")}</Th>
                      <Th>{t("columns.how")}</Th>
                      <Th>{t("columns.status")}</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.items.map((r) => (
                      <tr
                        key={r.id}
                        tabIndex={0}
                        aria-label={t("openLabel", { reference: r.reference })}
                        onClick={() => setOpen(r)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            setOpen(r);
                          }
                        }}
                        className="hover:bg-paper/50 focus-visible:bg-paper/50 cursor-pointer focus-visible:outline-none"
                      >
                        <Td className="text-[13px] whitespace-nowrap">
                          <p className="text-ink">{format.dateTime(when(r), { day: "numeric", month: "short", year: "numeric" })}</p>
                          <p className="text-muted">{format.dateTime(when(r), { hour: "numeric", minute: "2-digit" })}</p>
                        </Td>
                        <Td className="text-[13px]">
                          <p className="text-ink font-medium">{r.member.name ?? "—"}</p>
                          <p className="text-muted" dir="ltr">
                            {formatCardNumber(r.member.cardNumber) ?? "—"}
                          </p>
                        </Td>
                        <Td className="text-[13px]">
                          <p className="text-ink">{locale === "ar" ? r.offer.titleAr || r.offer.titleEn : r.offer.titleEn}</p>
                          <p className="text-muted font-mono text-[12px]">{r.reference}</p>
                        </Td>
                        <Td className="text-[13px]">
                          <p className="text-ink">{r.partner.name}</p>
                          <p className="text-muted">
                            {r.branch?.name ?? "—"}
                            {r.location?.distanceM != null ? ` · ${t("distance", { m: r.location.distanceM })}` : ""}
                          </p>
                        </Td>
                        <Td className="text-end text-[13px] font-semibold tabular-nums">{money(r.savings, r.currency)}</Td>
                        <Td className="text-[13px]">
                          <p className="text-ink">{t(`source.${r.source}`)}</p>
                          <p className="text-muted">{r.scannedBy?.name ?? "—"}</p>
                        </Td>
                        <Td>
                          <Badge tone={REDEMPTION_TONE[r.status]} dot>
                            {t(`status.${r.status}`)}
                          </Badge>
                        </Td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
                <Pagination page={page} pageSize={pageSize} total={data.total} onPageChange={setPage} onPageSizeChange={setPageSize} />
              </>
            )}
          </>
        )}
      </Panel>
      {open && <RedemptionDialog redemption={open} onClose={() => setOpen(null)} />}
    </>
  );
}
