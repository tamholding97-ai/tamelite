"use client";

import { useFormatter, useTranslations } from "next-intl";
import { usePeriodName } from "@/features/periods/hooks/use-periods";
import { AlertCircle, Check, CreditCard, MailPlus, Pencil, SearchX, Trash2, X } from "lucide-react";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { SortableTh } from "@/components/ui/sortable-th";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { Table, Td, Th } from "@/components/ui/table";
import { useErrorMessage } from "@/hooks/use-error-message";
import { CardTypeBadge, RequestStatusBadge } from "./card-badges";

const dateFormat = { month: "short", day: "numeric", year: "numeric" };

/**
 * `onReview(request, "approved" | "rejected")` adds Approve / Reject to pending rows.
 * `onEdit(request)` / `onDelete(request)` add Edit (pending) and Delete (pending or rejected).
 * `onResendPassword(request)` adds "Resend password" to approved rows whose member still has a
 * temporary password. `sort` ({ by, dir }) + `onSort(column)` make the headers sortable;
 * `filtered` changes the empty message.
 */
export function CardRequestsTable({ query, onReview, onEdit, onDelete, onResendPassword, sort, onSort, filtered = false }) {
  const t = useTranslations();
  const periodName = usePeriodName();
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  const { data, isPending, isError, error, refetch } = query;
  const hasActions = Boolean(onReview || onEdit || onDelete || onResendPassword);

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
    return filtered ? (
      <StateMessage icon={SearchX} title={t("cardRequests.emptyFiltered")} />
    ) : (
      <StateMessage icon={CreditCard} title={t("cardRequests.empty")} description={t("cardRequests.emptyHint")} />
    );
  }

  return (
    <Table className="min-w-[640px]">
      <thead>
        <tr>
          <SortableTh column="name" sort={sort} onSort={onSort}>{t("cardRequests.columns.name")}</SortableTh>
          <SortableTh column="cardType" sort={sort} onSort={onSort}>{t("cardRequests.columns.cardType")}</SortableTh>
          <SortableTh column="requestedAt" sort={sort} onSort={onSort}>{t("cardRequests.columns.date")}</SortableTh>
          <SortableTh column="status" sort={sort} onSort={onSort}>{t("cardRequests.columns.status")}</SortableTh>
          {hasActions && (
            <Th className="w-px">
              <span className="sr-only">{t("common.actions")}</span>
            </Th>
          )}
        </tr>
      </thead>
      <tbody>
        {data.items.map((row) => (
          <tr key={row.id} className="hover:bg-paper/50">
            <Td>
              <div className="flex items-center gap-3">
                <Avatar name={row.name} variant="solid" />
                <div className="min-w-0 max-w-64 leading-tight">
                  <p className="truncate font-bold text-ink" title={row.name}>{row.name}</p>
                  <p className="truncate text-xs text-muted" dir="ltr" title={row.email}>{row.email}</p>
                  {row.phone && <p className="truncate text-xs text-muted" dir="ltr">{row.phone}</p>}
                </div>
              </div>
            </Td>
            <Td>
              <CardTypeBadge type={row.cardType} name={row.cardTypeName} />
              {row.membershipPeriod && row.membershipPeriod !== "none" && <p className="mt-1 text-xs text-muted">{periodName(row.membershipPeriod)}</p>}
            </Td>
            <Td className="whitespace-nowrap text-[13px] text-muted">
              <time dateTime={row.requestedAt}>{format.dateTime(new Date(row.requestedAt), dateFormat)}</time>
              {row.requestedBy && <p className="text-xs">{t("cardRequests.addedBy", { name: row.requestedBy.name })}</p>}
              {row.deletedAt && (
                <p className="text-xs text-danger">
                  {t("cardRequests.deletedBy", {
                    name: row.deletedBy?.name ?? "—",
                    date: format.dateTime(new Date(row.deletedAt), dateFormat),
                  })}
                </p>
              )}
            </Td>
            <Td>
              <RequestStatusBadge status={row.status} />
            </Td>
            {hasActions && (
              <Td className="text-end">
                <div className="flex items-center justify-end gap-1.5">
                  {onReview && row.status === "pending" && (
                    <>
                      <Button size="sm" variant="secondary" onClick={() => onReview(row, "rejected")} tooltip={t("cardRequests.tooltips.reject")}>
                        <X className="size-3.5" aria-hidden />
                        {t("cardRequests.reject")}
                      </Button>
                      <Button size="sm" onClick={() => onReview(row, "approved")} tooltip={t("cardRequests.tooltips.approve")}>
                        <Check className="size-3.5" aria-hidden />
                        {t("cardRequests.approve")}
                      </Button>
                    </>
                  )}
                  {onResendPassword && row.canResendPassword && (
                    <Button size="sm" variant="secondary" onClick={() => onResendPassword(row)} tooltip={t("cardRequests.tooltips.resend")}>
                      <MailPlus className="size-3.5" aria-hidden />
                      {t("cardRequests.resend.button")}
                    </Button>
                  )}
                  {onEdit && row.status === "pending" && (
                    <Button variant="ghost" size="icon" onClick={() => onEdit(row)} aria-label={t("cardRequests.edit.label", { name: row.name })}>
                      <Pencil className="size-4" />
                    </Button>
                  )}
                  {onDelete && (row.status === "pending" || row.status === "rejected") && (
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => onDelete(row)}
                      aria-label={t("cardRequests.delete.label", { name: row.name })}
                      className="text-danger hover:bg-danger-soft"
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  )}
                </div>
              </Td>
            )}
          </tr>
        ))}
      </tbody>
    </Table>
  );
}
