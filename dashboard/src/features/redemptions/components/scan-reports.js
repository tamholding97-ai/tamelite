"use client";

import { useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { AlertCircle, ScanLine } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Pagination, usePagination } from "@/components/ui/pagination";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { Table, Td, Th } from "@/components/ui/table";
import { useErrorMessage } from "@/hooks/use-error-message";
import { Link } from "@/i18n/navigation";
import { useRedemptionsByPartner, useScans } from "../hooks/use-redemptions";
import { formatCardNumber } from "@/lib/card-number";

function Loading() {
  const tc = useTranslations("common");
  return (
    <div className="grid h-48 place-items-center">
      <Spinner label={tc("loading")} />
    </div>
  );
}

function Failed({ error, onRetry }) {
  const t = useTranslations("redemptions");
  const tc = useTranslations("common");
  const errorMessage = useErrorMessage();
  return (
    <StateMessage
      icon={AlertCircle}
      title={t("loadFailed")}
      description={errorMessage(error)}
      action={
        <Button variant="secondary" onClick={onRetry}>
          {tc("retry")}
        </Button>
      }
    />
  );
}

/** Every scan in the partner app, whatever happened. */
export function ScansTable({ search, dateFrom, dateTo }) {
  const t = useTranslations("redemptions");
  const format = useFormatter();
  const [result, setResult] = useState("");
  const { page, setPage, pageSize, setPageSize } = usePagination("redemption-scans");
  const { data, isPending, isError, error, refetch } = useScans({ search, dateFrom, dateTo, result: result || undefined, page, pageSize });
  return (
    <>
      <div className="border-line flex flex-wrap gap-2 border-b px-5 py-2">
        {["", "ok", "invalid_qr", "claim_expired", "claim_used", "already_redeemed", "other_partner", "replaced_qr", "qr_in_use"].map((r) => (
          <button
            key={r || "all"}
            type="button"
            onClick={() => {
              setResult(r);
              setPage(1);
            }}
            className={`rounded-full border px-2.5 py-0.5 text-[12px] ${result === r ? "border-brand bg-brand text-white" : "border-line text-ink hover:bg-paper"}`}
          >
            {r ? t(`scanResult.${r}`) : t("allResults")}
          </button>
        ))}
      </div>
      {isPending ? (
        <Loading />
      ) : isError ? (
        <Failed error={error} onRetry={() => refetch()} />
      ) : data.items.length === 0 ? (
        <StateMessage icon={ScanLine} title={t("empty.scans")} />
      ) : (
        <>
          <Table dense className="min-w-[980px]">
            <thead>
              <tr>
                <Th>{t("columns.when")}</Th>
                <Th>{t("columns.qr")}</Th>
                <Th>{t("columns.member")}</Th>
                <Th>{t("columns.where")}</Th>
                <Th>{t("columns.staff")}</Th>
                <Th>{t("columns.offer")}</Th>
                <Th>{t("columns.result")}</Th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((s) => (
                <tr key={s.id}>
                  <Td className="text-[13px] whitespace-nowrap">{format.dateTime(new Date(s.scannedAt), { dateStyle: "medium", timeStyle: "short" })}</Td>
                  <Td className="text-[13px]">{t(`qrKind.${s.kind}`)}</Td>
                  <Td className="text-[13px]">
                    <p className="text-ink">{s.member?.name ?? "—"}</p>
                    <p className="text-muted" dir="ltr">
                      {formatCardNumber(s.member?.cardNumber) ?? ""}
                    </p>
                  </Td>
                  <Td className="text-[13px]">
                    <p className="text-ink">{s.partner.name}</p>
                    <p className="text-muted">{s.branch ?? "—"}</p>
                  </Td>
                  <Td className="text-[13px]">{s.staff}</Td>
                  <Td className="text-[13px]">{s.offer ?? "—"}</Td>
                  <Td>
                    <Badge tone={s.result === "ok" ? (s.redemptionId ? "success" : "brand") : "danger"} dot>
                      {s.result === "ok" ? t(s.redemptionId ? "scanRedeemed" : "scanNotConfirmed") : t(`scanResult.${s.result}`)}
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
  );
}

/** Per partner: scans, redemptions and what members saved. */
export function PartnersReport({ dateFrom, dateTo }) {
  const t = useTranslations("redemptions");
  const format = useFormatter();
  const { data, isPending, isError, error, refetch } = useRedemptionsByPartner({ dateFrom, dateTo });
  if (isPending) return <Loading />;
  if (isError) return <Failed error={error} onRetry={() => refetch()} />;
  if (data.items.length === 0) return <StateMessage icon={ScanLine} title={t("empty.partners")} />;
  const money = (v) => `QAR ${format.number(v, { maximumFractionDigits: 2 })}`;
  return (
    <>
      <p className="border-line text-muted border-b px-5 py-2 text-[13px]">
        {t("partnersSummary", { scans: data.totals.scans, redemptions: data.totals.redemptions, saved: money(data.totals.membersSaved) })}
      </p>
      <Table dense className="min-w-[860px]">
        <thead>
          <tr>
            <Th>{t("columns.partner")}</Th>
            <Th className="text-end">{t("columns.scans")}</Th>
            <Th className="text-end">{t("columns.refused")}</Th>
            <Th className="text-end">{t("columns.redemptions")}</Th>
            <Th className="text-end">{t("columns.membersSaved")}</Th>
            <Th className="text-end">{t("columns.staffCount")}</Th>
            <Th>{t("columns.lastScan")}</Th>
          </tr>
        </thead>
        <tbody>
          {data.items.map((p) => (
            <tr key={p.partner.id}>
              <Td>
                <Link href={`/partners/${p.partner.id}`} className="text-ink hover:text-brand font-medium hover:underline">
                  {p.partner.name}
                </Link>
                {p.partner.code && <p className="text-muted font-mono text-[12px]">{p.partner.code}</p>}
              </Td>
              <Td className="text-end tabular-nums">{format.number(p.scans)}</Td>
              <Td className="text-end tabular-nums">{format.number(p.refused)}</Td>
              <Td className="text-end font-semibold tabular-nums">{format.number(p.redemptions)}</Td>
              <Td className="text-end tabular-nums">{money(p.membersSaved)}</Td>
              <Td className="text-end tabular-nums">{format.number(p.staff)}</Td>
              <Td className="text-muted text-[13px] whitespace-nowrap">
                {p.lastScanAt ? format.dateTime(new Date(p.lastScanAt), { dateStyle: "medium", timeStyle: "short" }) : "—"}
              </Td>
            </tr>
          ))}
        </tbody>
      </Table>
    </>
  );
}
