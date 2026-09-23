"use client";

import { useFormatter, useTranslations } from "next-intl";
import { AlertCircle, CreditCard } from "lucide-react";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { useErrorMessage } from "@/hooks/use-error-message";
import { CardTypeBadge, RequestStatusBadge } from "./card-badges";

const th = "px-5 py-3 text-start text-[13px] font-semibold text-muted";
const td = "px-5 py-3 align-middle";

export function CardRequestsTable({ query }) {
  const t = useTranslations();
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  const { data, isPending, isError, error, refetch } = query;

  if (isPending) {
    return (
      <div className="grid h-48 place-items-center">
        <Spinner label={t("common.loading")} />
      </div>
    );
  }
  if (isError) {
    return (
      <StateMessage
        icon={AlertCircle}
        title={t("cardRequests.loadFailed")}
        description={errorMessage(error)}
        action={<Button variant="secondary" onClick={() => refetch()}>{t("common.retry")}</Button>}
      />
    );
  }
  if (data.items.length === 0) {
    return <StateMessage icon={CreditCard} title={t("cardRequests.empty")} description={t("cardRequests.emptyHint")} />;
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px] border-collapse text-[13px]">
        <thead>
          <tr className="border-b border-line">
            <th scope="col" className={th}>{t("cardRequests.columns.name")}</th>
            <th scope="col" className={th}>{t("cardRequests.columns.cardType")}</th>
            <th scope="col" className={th}>{t("cardRequests.columns.date")}</th>
            <th scope="col" className={th}>{t("cardRequests.columns.status")}</th>
          </tr>
        </thead>
        <tbody>
          {data.items.map((row) => (
            <tr key={row.id} className="border-b border-line last:border-b-0 hover:bg-paper/40">
              <td className={td}>
                <div className="flex items-center gap-3">
                  <Avatar name={row.name} variant="solid" />
                  <div className="min-w-0 leading-tight">
                    <p className="font-bold text-ink">{row.name}</p>
                    <p className="truncate text-xs text-muted" dir="ltr">{row.email}</p>
                  </div>
                </div>
              </td>
              <td className={td}>
                <CardTypeBadge type={row.cardType} />
              </td>
              <td className={`${td} whitespace-nowrap text-muted`}>
                <time dateTime={row.requestedAt}>
                  {format.dateTime(new Date(row.requestedAt), { month: "short", day: "numeric", year: "numeric" })}
                </time>
              </td>
              <td className={td}>
                <RequestStatusBadge status={row.status} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
