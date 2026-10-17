"use client";

import { useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { AlertCircle, CalendarPlus, Download, KeyRound, Pencil, QrCode, ShieldCheck, ShieldOff, Smartphone, ToggleRight, UserPlus, Users } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { FilterPanel, FiltersButton, useFilters } from "@/components/ui/filter-panel";
import { Input, Select } from "@/components/ui/input";
import { Pagination, usePagination } from "@/components/ui/pagination";
import { Panel } from "@/components/ui/panel";
import { SortableTh } from "@/components/ui/sortable-th";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { StatusTabs } from "@/components/ui/status-tabs";
import { Table, Td, Th } from "@/components/ui/table";
import { Tooltip } from "@/components/ui/tooltip";
import { useErrorMessage } from "@/hooks/use-error-message";
import { cn } from "@/lib/cn";
import { useAuth } from "@/features/auth/auth-provider";
import { CardTypeBadge } from "@/features/card-requests/components/card-badges";
import { useCardTypes } from "@/features/card-types/hooks/use-card-types";
import { useMembers } from "../hooks/use-members";
import { MemberDialog } from "./member-dialog";
import { CardDownloadDialog } from "./card-download-dialog";
import { MemberQrDialog } from "./member-qr-dialog";
import { LastActiveCell, TimeOnAppCell } from "./activity-cells";
import { SegmentBar } from "./segment-bar";
import { EndDateCell, MembershipCell } from "./membership-cell";
import { MemberStatusDialog, statusTargets } from "./member-status-dialog";
import { RenewDialog } from "./renew-dialog";
import { TwoFactorOffDialog } from "./two-factor-off-dialog";
import { formatCardNumber } from "@/lib/card-number";
import { useRouter } from "@/i18n/navigation";

// A click on a button, link or field inside a row does only that; anywhere else opens the member
const isControl = (e) => Boolean(e.target.closest("button, a, input, select, [role=dialog]"));

const STATUS_TONES = { active: "success", waiting: "warning", suspended: "danger", expired: "warning", deactivated: "neutral", deleted: "neutral" };
const SOURCE_ICONS = { mobile_app: Smartphone, admin_request: UserPlus };
const NO_FILTERS = { name: "", email: "", phone: "", cardNumber: "", cardType: "", source: "", dateFrom: "", dateTo: "" };
const dateFormat = { month: "short", day: "numeric", year: "numeric" };
// Actions stay in view while the wide table scrolls sideways (solid background, soft edge shadow)
const STICKY_END = "sticky end-0 z-[1] shadow-[-8px_0_8px_-8px_rgb(19_35_43/0.18)] rtl:shadow-[8px_0_8px_-8px_rgb(19_35_43/0.18)]";

export function MembersView() {
  const t = useTranslations();
  const router = useRouter();
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  const { can } = useAuth();
  const canManage = can("members.manage"); // super admin only by default
  // Like Card Requests: "All" leaves out deactivated members, which only managers can list
  const statusTabs = ["", "active", "waiting", "suspended", "expired", ...(canManage ? ["deactivated", "deleted"] : [])];

  // Opens on Active members
  const [status, setStatus] = useState("active");
  const [segment, setSegment] = useState("");
  const [sort, setSort] = useState({ by: "createdAt", dir: "asc" }); // oldest first, like Card Requests
  const [editing, setEditing] = useState(null);
  const [renewing, setRenewing] = useState(null);
  const [qrMember, setQrMember] = useState(null);
  const [downloadMember, setDownloadMember] = useState(null);
  const [statusMember, setStatusMember] = useState(null); // member whose status is being changed
  const [twoFactorMember, setTwoFactorMember] = useState(null); // member whose 2FA is being turned off
  const { page, setPage, pageSize, setPageSize, resetPage } = usePagination("members");
  const filters = useFilters(NO_FILTERS, { onChange: resetPage });
  const { data: cardTypes = [] } = useCardTypes();
  const { data, isPending, isError, error, isFetching, refetch } = useMembers({
    page,
    pageSize,
    status,
    segment: segment || undefined,
    ...filters.applied,
    sortBy: sort.by,
    sortDir: sort.dir,
  });

  const onSort = (column) => {
    setSort((current) => ({ by: column, dir: current.by === column && current.dir === "asc" ? "desc" : "asc" }));
    resetPage();
  };
  const hasFilters = filters.activeCount > 0;
  const f = filters.filters;
  const sortProps = { sort, onSort };

  return (
    <>
      <PageHeader title={t("members.title")} description={t("members.description")} />

      <Panel>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3">
          <StatusTabs
            label={t("members.columns.status")}
            value={status}
            onChange={(value) => {
              setStatus(value);
              resetPage();
            }}
            options={statusTabs.map((value) => ({
              value,
              label: value ? t(`members.status.${value}`) : t("members.all"),
              tooltip: t(`members.tabTooltips.${value || "all"}`),
            }))}
          />
          <div className="flex items-center gap-3">
            {isFetching && !isPending && <Spinner />}
            <FiltersButton open={filters.open} onToggle={filters.toggle} count={filters.activeCount} controls="member-filters" />
          </div>
        </div>

        <SegmentBar
          value={segment}
          onChange={(value) => {
            setSegment(value);
            // Top savers: the biggest savers first
            if (value === "topSavers") setSort({ by: "saved", dir: "desc" });
            resetPage();
          }}
        />

        <FilterPanel id="member-filters" open={filters.open} onClear={filters.clear} canClear={hasFilters}>
          <Field label={t("members.fields.name")} htmlFor="mf-name">
            <Input id="mf-name" type="search" value={f.name} onChange={filters.set("name")} />
          </Field>
          <Field label={t("members.fields.email")} htmlFor="mf-email">
            <Input id="mf-email" type="search" dir="ltr" value={f.email} onChange={filters.set("email")} />
          </Field>
          <Field label={t("members.fields.phone")} htmlFor="mf-phone">
            <Input id="mf-phone" type="search" dir="ltr" inputMode="tel" value={f.phone} onChange={filters.set("phone")} />
          </Field>
          <Field label={t("members.fields.cardNumber")} htmlFor="mf-card">
            <Input id="mf-card" type="search" dir="ltr" value={f.cardNumber} onChange={filters.set("cardNumber")} placeholder="TE…" />
          </Field>
          <Field label={t("members.fields.cardType")} htmlFor="mf-type">
            <Select id="mf-type" value={f.cardType} onChange={filters.set("cardType")}>
              <option value="">{t("members.allCardTypes")}</option>
              {cardTypes.map((type) => (
                <option key={type.id} value={type.key}>
                  {type.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("members.columns.source")} htmlFor="mf-source">
            <Select id="mf-source" value={f.source} onChange={filters.set("source")}>
              <option value="">{t("members.allSources")}</option>
              {["mobile_app", "admin_request"].map((s) => (
                <option key={s} value={s}>
                  {t(`members.source.${s}`)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("members.filters.dateFrom")} htmlFor="mf-from">
            <Input id="mf-from" type="date" value={f.dateFrom} max={f.dateTo || undefined} onChange={filters.set("dateFrom")} />
          </Field>
          <Field label={t("members.filters.dateTo")} htmlFor="mf-to">
            <Input id="mf-to" type="date" value={f.dateTo} min={f.dateFrom || undefined} onChange={filters.set("dateTo")} />
          </Field>
        </FilterPanel>

        {isPending ? (
          <div className="grid h-64 place-items-center">
            <Spinner label={t("common.loading")} />
          </div>
        ) : isError ? (
          <StateMessage
            icon={AlertCircle}
            title={t("members.loadFailed")}
            description={errorMessage(error)}
            action={<Button variant="secondary" onClick={() => refetch()}>{t("common.retry")}</Button>}
          />
        ) : data.items.length === 0 ? (
          <StateMessage
            icon={Users}
            title={hasFilters || status || segment ? t("members.emptyFiltered") : t("members.empty")}
            description={hasFilters || status || segment ? undefined : t("members.emptyHint")}
            action={
              hasFilters && (
                <Button variant="secondary" onClick={filters.clear}>
                  {t("members.clearFilters")}
                </Button>
              )
            }
          />
        ) : (
          <>
            <Table dense className="min-w-[1280px]">
              <thead>
                <tr>
                  <SortableTh column="name" {...sortProps}>{t("members.columns.member")}</SortableTh>
                  <SortableTh column="cardNumber" {...sortProps}>{t("members.columns.cardNumber")}</SortableTh>
                  <SortableTh column="cardType" {...sortProps}>{t("members.columns.cardType")}</SortableTh>
                  <SortableTh column="membershipStart" {...sortProps}>{t("members.columns.membership")}</SortableTh>
                  <SortableTh column="membershipEnd" {...sortProps}>{t("members.columns.endDate")}</SortableTh>
                  <SortableTh column="status" {...sortProps}>{t("members.columns.status")}</SortableTh>
                  <SortableTh column="lastActive" {...sortProps}>{t("members.columns.lastActive")}</SortableTh>
                  <SortableTh column="timeOnApp" {...sortProps}>{t("members.columns.timeOnApp")}</SortableTh>
                  <SortableTh column="saved" {...sortProps} className="text-end">{t("members.columns.saved")}</SortableTh>
                  <SortableTh column="source" {...sortProps}>{t("members.columns.source")}</SortableTh>
                  <SortableTh column="createdAt" {...sortProps}>{t("members.columns.joined")}</SortableTh>
                  {canManage && (
                    <Th className={cn(STICKY_END, "w-px bg-[color-mix(in_srgb,var(--color-paper)_60%,var(--color-surface))]")}>
                      <span className="sr-only">{t("common.actions")}</span>
                    </Th>
                  )}
                </tr>
              </thead>
              <tbody>
                {data.items.map((member) => {
                  const SourceIcon = SOURCE_ICONS[member.source] ?? Smartphone;
                  const changed = member.statusChangedAt && ["suspended", "expired", "deactivated", "deleted"].includes(member.status);
                  return (
                    <tr
                      key={member.id}
                      onClick={(e) => !isControl(e) && router.push(`/members/${member.id}`)}
                      className="group hover:bg-paper/50 cursor-pointer"
                    >
                      <Td>
                        <div className="flex items-center gap-3">
                          <Avatar name={member.name} />
                          <div className="min-w-0 max-w-56 leading-tight">
                            <p className="flex items-center gap-1 truncate font-medium" title={member.name}>
                              <span className="truncate">{member.name}</span>
                              {member.twoFactorEnabled && (
                                <Tooltip content={t("members.twoFactor.on")}>
                                  <ShieldCheck className="size-3.5 shrink-0 text-success" aria-label={t("members.twoFactor.on")} />
                                </Tooltip>
                              )}
                            </p>
                            <p className="truncate text-[13px] text-muted" dir="ltr" title={member.email}>{member.email}</p>
                            {member.phone && <p className="truncate text-[13px] text-muted" dir="ltr">{member.phone}</p>}
                          </div>
                        </div>
                      </Td>
                      <Td className="whitespace-nowrap font-mono text-[13px]" dir="ltr">
                        {formatCardNumber(member.cardNumber) ?? <span className="font-sans text-muted">—</span>}
                      </Td>
                      <Td>
                        {member.cardType ? (
                          <CardTypeBadge type={member.cardType} name={member.cardTypeName} />
                        ) : (
                          <span className="text-[13px] text-muted">{t("members.noCard")}</span>
                        )}
                      </Td>
                      <Td>
                        <MembershipCell member={member} />
                      </Td>
                      <Td>
                        <EndDateCell member={member} />
                      </Td>
                      <Td>
                        <Badge tone={STATUS_TONES[member.status] ?? "neutral"} dot>
                          {t(`members.status.${member.status}`)}
                        </Badge>
                        {changed && (
                          <p className="mt-1 whitespace-nowrap text-xs text-muted">
                            {member.closedByMember
                              ? t("members.closedByMember", { date: format.dateTime(new Date(member.statusChangedAt), dateFormat) })
                              : member.statusChangedBy
                              ? t("members.statusChangedBy", {
                                  name: member.statusChangedBy.name,
                                  date: format.dateTime(new Date(member.statusChangedAt), dateFormat),
                                })
                              : t("members.statusChangedAutomatically", {
                                  date: format.dateTime(new Date(member.statusChangedAt), dateFormat),
                                })}
                          </p>
                        )}
                      </Td>
                      <Td>
                        <LastActiveCell at={member.lastActiveAt} />
                      </Td>
                      <Td>
                        <TimeOnAppCell seconds={member.timeOnAppSeconds} />
                      </Td>
                      <Td className="text-end whitespace-nowrap text-[13px] tabular-nums">
                        {member.totalSaved > 0 ? (
                          <span className="text-success font-medium">{format.number(member.totalSaved, { style: "currency", currency: "QAR", maximumFractionDigits: 0 })}</span>
                        ) : (
                          <span className="text-muted">—</span>
                        )}
                      </Td>
                      <Td className="whitespace-nowrap text-[13px]">
                        <span className="inline-flex items-center gap-1.5 text-muted">
                          <SourceIcon className="size-3.5" aria-hidden />
                          {t(`members.source.${member.source}`)}
                          {member.mustChangePassword && (
                            <Tooltip content={t("members.tempPasswordPending")}>
                              <span tabIndex={0} className="text-warning" aria-label={t("members.tempPasswordPending")}>
                                <KeyRound className="size-3.5" aria-hidden />
                              </span>
                            </Tooltip>
                          )}
                        </span>
                      </Td>
                      <Td className="whitespace-nowrap text-[13px] text-muted">{format.dateTime(new Date(member.createdAt), dateFormat)}</Td>
                      {canManage && (
                        <Td className={cn(STICKY_END, "bg-surface group-hover:bg-[color-mix(in_srgb,var(--color-paper)_50%,var(--color-surface))]")}>
                          <MemberActions
                            freeCard={cardTypes.some((c) => c.key === member.cardType && c.isFree)}
                            member={member}
                            onEdit={() => setEditing(member)}
                            onRenew={() => setRenewing(member)}
                            onQr={() => setQrMember(member)}
                            onDownload={() => setDownloadMember(member)}
                            onStatus={() => setStatusMember(member)}
                            onTwoFactorOff={() => setTwoFactorMember(member)}
                          />
                        </Td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </Table>

            <Pagination page={page} pageSize={pageSize} total={data.total} onPageChange={setPage} onPageSizeChange={setPageSize} />
          </>
        )}
      </Panel>

      {canManage && (
        <>
          <MemberDialog member={editing} onClose={() => setEditing(null)} />
          <RenewDialog member={renewing} onClose={() => setRenewing(null)} />
          <MemberStatusDialog member={statusMember} onClose={() => setStatusMember(null)} />
          <TwoFactorOffDialog member={twoFactorMember} onClose={() => setTwoFactorMember(null)} />
          <MemberQrDialog member={qrMember} canManage={canManage} onClose={() => setQrMember(null)} />
          <CardDownloadDialog member={downloadMember} onClose={() => setDownloadMember(null)} />
        </>
      )}
    </>
  );
}

/**
 * Edit, Renew and Change status (active / suspended / deactivated).
 * Expired: Renew brings them back. Deactivated: only Change status (to reactivate).
 */
function MemberActions({ member, freeCard, onEdit, onRenew, onQr, onDownload, onStatus, onTwoFactorOff }) {
  const t = useTranslations("members.actions");
  const icon = "size-4";

  // Deleted by the member in the app: kept for the record, nothing to change
  if (member.status === "deleted") return null;
  const statusButton = statusTargets(member).length > 0 && (
    <Button variant="ghost" size="icon" onClick={onStatus} aria-label={t("changeStatusLabel", { name: member.name })} tooltip={t("changeStatus")}>
      <ToggleRight className={icon} />
    </Button>
  );
  if (member.status === "deactivated") return <div className="flex justify-end">{statusButton}</div>;
  // Lifetime memberships and free cards (no period) have nothing to renew
  const canRenew = Boolean(member.cardType) && Boolean(member.membershipPeriod) && !freeCard && !["lifetime", "none"].includes(member.membershipPeriod);
  return (
    <div className="flex items-center justify-end gap-1">
      <Button variant="ghost" size="icon" onClick={onEdit} aria-label={t("edit", { name: member.name })}>
        <Pencil className={icon} />
      </Button>
      <Button variant="ghost" size="icon" onClick={onQr} aria-label={t("qrLabel", { name: member.name })} tooltip={t("qr")}>
        <QrCode className={icon} />
      </Button>
      {/* Only a paid card is a physical card to download */}
      {member.cardType && !freeCard && (
        <Button variant="ghost" size="icon" onClick={onDownload} aria-label={t("downloadCardLabel", { name: member.name })} tooltip={t("downloadCard")}>
          <Download className={icon} />
        </Button>
      )}
      {canRenew && (
        <Button
          variant="ghost"
          size="icon"
          onClick={onRenew}
          aria-label={t("renewLabel", { name: member.name })}
          className={member.status === "expired" ? "text-brand hover:bg-brand-soft" : undefined}
        >
          <CalendarPlus className={icon} />
        </Button>
      )}
      {member.twoFactorEnabled && (
        <Button
          variant="ghost"
          size="icon"
          onClick={onTwoFactorOff}
          aria-label={t("twoFactorOffLabel", { name: member.name })}
          tooltip={t("twoFactorOff")}
        >
          <ShieldOff className={icon} />
        </Button>
      )}
      {statusButton}
    </div>
  );
}
