"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Plus } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { FilterPanel, FiltersButton, useFilters } from "@/components/ui/filter-panel";
import { Input, Select } from "@/components/ui/input";
import { Pagination, usePagination } from "@/components/ui/pagination";
import { Panel } from "@/components/ui/panel";
import { StatusTabs } from "@/components/ui/status-tabs";
import { useAuth } from "@/features/auth/auth-provider";
import { useCardTypes } from "@/features/card-types/hooks/use-card-types";
import { useCardRequests } from "../hooks/use-card-requests";
import { CardRequestDialog } from "./card-request-dialog";
import { CardRequestsTable } from "./card-requests-table";
import { DeleteCardRequestDialog } from "./delete-card-request-dialog";
import { ResendPasswordDialog } from "./resend-password-dialog";
import { ReviewDialog, TemporaryPasswordDialog } from "./review-dialogs";

const NO_FILTERS = { name: "", email: "", phone: "", cardType: "", dateFrom: "", dateTo: "" };

export function CardRequestsView() {
  const t = useTranslations("cardRequests");
  const { can } = useAuth();
  const canManage = can("cardRequests.manage"); // super admin only by default
  // Deleted requests are kept in the database; only managers can list them
  const statusTabs = ["", "pending", "approved", "rejected", ...(canManage ? ["deleted"] : [])];

  // Opens on Pending: the requests waiting for a decision
  const [status, setStatus] = useState("pending");
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [resending, setResending] = useState(null);
  const [review, setReview] = useState(null); // { request, decision }
  const [issued, setIssued] = useState(null); // { name, email, password, emailDelivery, resent? } shown once
  // Default: waiting-for-approval on top, then newest first. Clicking a header sorts by that column only.
  const [sort, setSort] = useState({ by: "requestedAt", dir: "desc", pendingFirst: true });

  const { page, setPage, pageSize, setPageSize, resetPage } = usePagination("cardRequests");
  const filters = useFilters(NO_FILTERS, { onChange: resetPage });
  const { data: cardTypes = [] } = useCardTypes();
  const query = useCardRequests({
    limit: pageSize,
    offset: (page - 1) * pageSize,
    status,
    ...filters.applied,
    sortBy: sort.by,
    sortDir: sort.dir,
    pendingFirst: sort.pendingFirst,
  });

  // Same column again flips the direction; a new column starts ascending
  const onSort = (column) => {
    setSort((current) => ({ by: column, dir: current.by === column && current.dir === "asc" ? "desc" : "asc", pendingFirst: false }));
    resetPage();
  };

  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("description")}
        actions={
          can("cardRequests.create") && (
            <Button onClick={() => setAdding(true)}>
              <Plus className="size-4" aria-hidden />
              {t("addButton")}
            </Button>
          )
        }
      />
      <Panel>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3">
          <StatusTabs
            label={t("filterLabel")}
            value={status}
            onChange={(value) => {
              setStatus(value);
              resetPage();
            }}
            options={statusTabs.map((value) => ({
              value,
              label: value ? t(`status.${value}`) : t("all"),
              tooltip: t(`tabTooltips.${value || "all"}`),
            }))}
          />
          <FiltersButton open={filters.open} onToggle={filters.toggle} count={filters.activeCount} controls="card-request-filters" />
        </div>

        <FilterPanel id="card-request-filters" open={filters.open} onClear={filters.clear} canClear={filters.activeCount > 0}>
          <Field label={t("fields.name")} htmlFor="crf-name">
            <Input id="crf-name" type="search" value={filters.filters.name} onChange={filters.set("name")} />
          </Field>
          <Field label={t("fields.email")} htmlFor="crf-email">
            <Input id="crf-email" type="search" dir="ltr" value={filters.filters.email} onChange={filters.set("email")} />
          </Field>
          <Field label={t("fields.phone")} htmlFor="crf-phone">
            <Input id="crf-phone" type="search" dir="ltr" inputMode="tel" value={filters.filters.phone} onChange={filters.set("phone")} />
          </Field>
          <Field label={t("fields.cardType")} htmlFor="crf-type">
            <Select id="crf-type" value={filters.filters.cardType} onChange={filters.set("cardType")}>
              <option value="">{t("allCardTypes")}</option>
              {cardTypes.map((type) => (
                <option key={type.id} value={type.key}>
                  {type.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("filters.dateFrom")} htmlFor="crf-from">
            <Input id="crf-from" type="date" value={filters.filters.dateFrom} max={filters.filters.dateTo || undefined} onChange={filters.set("dateFrom")} />
          </Field>
          <Field label={t("filters.dateTo")} htmlFor="crf-to">
            <Input id="crf-to" type="date" value={filters.filters.dateTo} min={filters.filters.dateFrom || undefined} onChange={filters.set("dateTo")} />
          </Field>
        </FilterPanel>

        <CardRequestsTable
          query={query}
          sort={sort}
          onSort={onSort}
          filtered={filters.activeCount > 0}
          onReview={can("cardRequests.review") ? (request, decision) => setReview({ request, decision }) : undefined}
          onEdit={canManage ? setEditing : undefined}
          onDelete={canManage ? setDeleting : undefined}
          onResendPassword={canManage ? setResending : undefined}
        />
        {query.data && (
          <Pagination
            page={page}
            pageSize={pageSize}
            total={query.data.total}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
          />
        )}
      </Panel>

      {can("cardRequests.create") && <CardRequestDialog open={adding} onClose={() => setAdding(false)} />}
      {canManage && (
        <>
          <CardRequestDialog open={Boolean(editing)} request={editing} onClose={() => setEditing(null)} />
          <DeleteCardRequestDialog request={deleting} onClose={() => setDeleting(null)} />
          <ResendPasswordDialog request={resending} onClose={() => setResending(null)} onIssued={setIssued} />
        </>
      )}
      <ReviewDialog review={review} onClose={() => setReview(null)} onIssued={setIssued} />
      <TemporaryPasswordDialog issued={issued} onClose={() => setIssued(null)} />
    </>
  );
}
