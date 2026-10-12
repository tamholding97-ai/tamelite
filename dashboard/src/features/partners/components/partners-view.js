"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";
import { AlertCircle, Building2, ChevronRight, MapPin, MapPinOff, Pencil, Plus, PowerOff, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { CategorySelect } from "@/components/ui/category-select";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { FilterPanel, FiltersButton, useFilters } from "@/components/ui/filter-panel";
import { Input } from "@/components/ui/input";
import { Pagination, usePagination } from "@/components/ui/pagination";
import { Panel } from "@/components/ui/panel";
import { SortableTh } from "@/components/ui/sortable-th";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { StatusTabs } from "@/components/ui/status-tabs";
import { Table, Td, Th } from "@/components/ui/table";
import { Link, useRouter } from "@/i18n/navigation";
import { useErrorMessage } from "@/hooks/use-error-message";
import { useCategories } from "@/features/categories/hooks/use-categories";
import { useDeactivatePartner, usePartners, useUpdatePartner } from "../hooks/use-partners";
import { BranchesDialog } from "./branches-dialog";
import { PartnerDialog } from "./partner-dialog";

/** The partner's logo, or its first letter. */
export function PartnerLogo({ partner, className = "size-10" }) {
  const logo = partner.logo?.urls?.small;
  return (
    <span className={`bg-brand-soft/60 text-brand grid shrink-0 place-items-center overflow-hidden rounded-lg font-semibold ${className}`}>
      {logo ? (
        // eslint-disable-next-line @next/next/no-img-element -- uploaded pictures come from the API's media address
        <img src={logo} alt="" className="size-full object-cover" />
      ) : (
        partner.name.slice(0, 1).toUpperCase()
      )}
    </span>
  );
}

/** Active branches (the first few names), and a warning for branches without a pin. */
function BranchesCell({ partner, onOpen }) {
  const t = useTranslations("partners.branches");
  const active = partner.branches.filter((b) => b.isActive);
  const noPin = active.filter((b) => !b.hasPin).length;
  if (active.length === 0) {
    return (
      <button type="button" onClick={onOpen} className="text-brand cursor-pointer text-[13px] hover:underline">
        {t("addFirst")}
      </button>
    );
  }
  return (
    <button type="button" onClick={onOpen} className="cursor-pointer text-start text-[13px] hover:underline">
      <span className="flex items-center gap-1.5">
        <MapPin className="text-muted size-3.5 shrink-0" aria-hidden />
        {active
          .slice(0, 2)
          .map((b) => b.name)
          .join(", ")}
        {active.length > 2 && <span className="text-muted">{t("more", { count: active.length - 2 })}</span>}
      </span>
      {noPin > 0 && (
        <span className="text-warning mt-0.5 flex items-center gap-1.5">
          <MapPinOff className="size-3.5 shrink-0" aria-hidden />
          {t("withoutPin", { count: noPin })}
        </span>
      )}
    </button>
  );
}

const NO_FILTERS = { name: "", categoryId: "", branch: "", phone: "", email: "" };

/**
 * Partners: the shops, restaurants and venues that give the offers. Active / inactive tabs, filters
 * and sortable columns; never deleted (inactive hides their offers in the app).
 */
export function PartnersView() {
  const t = useTranslations();
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  const [tab, setTab] = useState("active");
  const { page, setPage, pageSize, setPageSize, resetPage } = usePagination("partners", 20);
  const params = useSearchParams();
  // Opened from a category ("partners using it"): start filtered by it
  const filters = useFilters({ ...NO_FILTERS, categoryId: params.get("category") ?? "" }, { onChange: resetPage });
  const f = filters.filters;
  const [sort, setSort] = useState({ by: "name", dir: "asc" });
  const onSort = (column) => {
    setSort((current) => ({ by: column, dir: current.by === column && current.dir === "asc" ? "desc" : "asc" }));
    resetPage();
  };
  const sortProps = { sort, onSort };
  const applied = Object.fromEntries(Object.entries(filters.applied).filter(([, v]) => v));
  const { data, isPending, isError, error, isFetching, refetch } = usePartners({
    status: tab,
    ...applied,
    page,
    pageSize,
    sortBy: sort.by,
    sortDir: sort.dir,
  });
  const { data: categories } = useCategories();
  const filtered = filters.activeCount > 0;
  const update = useUpdatePartner();
  const deactivate = useDeactivatePartner();
  const [ask, askDialog] = useConfirm();
  const [editing, setEditing] = useState(undefined); // undefined = closed, null = new, object = edit
  const [confirm, setConfirm] = useState(null);
  const [branchesOf, setBranchesOf] = useState(null);
  const router = useRouter();
  const open = (partner) => router.push(`/partners/${partner.id}`);

  const activate = async (partner) => {
    if (await ask({ title: t("confirm.partnerActivate.title", { name: partner.name }), description: t("confirm.partnerActivate.description"), confirmLabel: t("confirm.activate") })) activateNow(partner);
  };
  const activateNow = (partner) =>
    update.mutate(
      { id: partner.id, isActive: true },
      { onSuccess: () => toast.success(t("partners.activated", { name: partner.name })), onError: (err) => toast.error(errorMessage(err)) },
    );
  const runDeactivate = () =>
    deactivate.mutate(confirm.id, {
      onSuccess: () => {
        toast.success(t("partners.deactivateDialog.done", { name: confirm.name }));
        setConfirm(null);
      },
      onError: (err) => toast.error(errorMessage(err)),
    });

  return (
    <>
      {askDialog}
      <PageHeader
        title={t("partners.title")}
        description={t("partners.description")}
        actions={
          <Button onClick={() => setEditing(null)}>
            <Plus className="size-4" aria-hidden />
            {t("partners.add.button")}
          </Button>
        }
      />
      <Panel>
        <div className="border-line flex flex-wrap items-center gap-3 border-b px-5 py-3">
          <StatusTabs
            label={t("partners.columns.status")}
            value={tab}
            onChange={(value) => {
              setTab(value);
              resetPage();
            }}
            options={["active", "inactive"].map((value) => ({
              value,
              label: data ? `${t(`partners.${value}`)} (${format.number(data.counts[value])})` : t(`partners.${value}`),
            }))}
          />
          <div className="ms-auto flex items-center gap-3">
            {isFetching && !isPending && <Spinner />}
            <FiltersButton open={filters.open} onToggle={filters.toggle} count={filters.activeCount} controls="partner-filters" />
          </div>
        </div>
        <FilterPanel
          id="partner-filters"
          open={filters.open}
          onClear={() => {
            filters.clear();
            filters.set("categoryId")({ target: { value: "" } });
          }}
          canClear={filtered}
        >
          <Field label={t("partners.filters.name")} htmlFor="pf-name">
            <Input id="pf-name" type="search" value={f.name} onChange={filters.set("name")} />
          </Field>
          <Field label={t("partners.columns.category")} htmlFor="pf-category">
            <CategorySelect
              id="pf-category"
              items={categories?.items ?? []}
              value={f.categoryId}
              onChange={(value) => filters.set("categoryId")({ target: { value } })}
              anyLabel={t("partners.filters.any")}
            />
          </Field>
          <Field label={t("partners.filters.branch")} htmlFor="pf-branch">
            <Input id="pf-branch" type="search" value={f.branch} onChange={filters.set("branch")} placeholder="Porto Arabia" />
          </Field>
          <Field label={t("partners.columns.phone")} htmlFor="pf-phone">
            <Input id="pf-phone" type="search" dir="ltr" inputMode="tel" value={f.phone} onChange={filters.set("phone")} />
          </Field>
          <Field label={t("partners.fields.email")} htmlFor="pf-email">
            <Input id="pf-email" type="search" dir="ltr" value={f.email} onChange={filters.set("email")} />
          </Field>
        </FilterPanel>
        {isPending ? (
          <div className="grid h-48 place-items-center">
            <Spinner label={t("common.loading")} />
          </div>
        ) : isError ? (
          <StateMessage
            icon={AlertCircle}
            title={t("partners.loadFailed")}
            description={errorMessage(error)}
            action={
              <Button variant="secondary" onClick={() => refetch()}>
                {t("common.retry")}
              </Button>
            }
          />
        ) : data.items.length === 0 ? (
          <StateMessage
            icon={Building2}
            title={t(filtered ? "partners.noMatch" : tab === "active" ? "partners.empty" : "partners.emptyInactive")}
            description={filtered ? undefined : t(tab === "active" ? "partners.emptyHint" : "partners.emptyInactiveHint")}
          />
        ) : (
          <>
            <Table className="min-w-[900px]">
              <thead>
                <tr>
                  <SortableTh column="name" {...sortProps}>
                    {t("partners.columns.partner")}
                  </SortableTh>
                  <SortableTh column="category" {...sortProps}>
                    {t("partners.columns.category")}
                  </SortableTh>
                  <Th>{t("partners.columns.branches")}</Th>
                  <SortableTh column="branches" {...sortProps} className="text-end">
                    {t("partners.columns.branchCount")}
                  </SortableTh>
                  <Th>{t("partners.columns.contact")}</Th>
                  <SortableTh column="offers" {...sortProps} className="text-end">
                    {t("partners.columns.offers")}
                  </SortableTh>
                  <Th className="w-px">
                    <span className="sr-only">{t("common.actions")}</span>
                  </Th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((partner) => (
                  <tr
                    key={partner.id}
                    onClick={(e) => !e.target.closest("button, a") && open(partner)}
                    className="hover:bg-brand-soft/25 cursor-pointer transition-colors"
                  >
                    <Td>
                      <div className="flex items-center gap-3">
                        <PartnerLogo partner={partner} />
                        <div className="min-w-0">
                          <Link href={`/partners/${partner.id}`} className="hover:text-brand font-medium hover:underline">
                            {partner.name}
                          </Link>
                          {(partner.fromApplication || (partner.isActive && !partner.isShownInApp)) && (
                            <p className="mt-0.5 flex flex-wrap gap-1">
                              {partner.fromApplication && <Badge tone="brand" className="whitespace-nowrap">{t("partners.fromApplication")}</Badge>}
                              {/* Active, but members don't see it: no branch has a live offer */}
                              {partner.isActive && !partner.isShownInApp && (
                                <Badge tone="warning" dot className="whitespace-nowrap" title={t("partners.notInAppHint")}>
                                  {t("partners.notInApp")}
                                </Badge>
                              )}
                            </p>
                          )}
                        </div>
                      </div>
                    </Td>
                    <Td className="text-[13px]">
                      {partner.category ? (
                        <span className={partner.category.isShown ? undefined : "text-muted line-through"}>{partner.category.name}</span>
                      ) : (
                        <button type="button" onClick={() => setEditing(partner)} className="text-warning cursor-pointer hover:underline">
                          {t("partners.setCategory")}
                        </button>
                      )}
                    </Td>
                    <Td>
                      <BranchesCell partner={partner} onOpen={() => setBranchesOf(partner)} />
                    </Td>
                    <Td className="text-end">
                      <button
                        type="button"
                        onClick={() => setBranchesOf(partner)}
                        className="bg-brand-soft/60 text-brand-strong hover:bg-brand-soft inline-grid min-w-7 cursor-pointer place-items-center rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums"
                        aria-label={t("partners.branches.manageLabel", { name: partner.name })}
                      >
                        {format.number(partner.branchCount)}
                      </button>
                    </Td>
                    <Td className="text-[13px]" dir="ltr">
                      {partner.phone || partner.email ? (
                        <>
                          {partner.phone && <p>{partner.phone}</p>}
                          {partner.email && <p className="text-muted">{partner.email}</p>}
                        </>
                      ) : (
                        "—"
                      )}
                    </Td>
                    <Td className="text-end tabular-nums">
                      <Link href={`/offers?partner=${partner.id}`} className="text-brand hover:underline">
                        {format.number(partner.offerCount)}
                      </Link>
                    </Td>
                    <Td>
                      <div className="flex justify-end gap-1">
                        <Button variant="ghost" size="icon" onClick={() => setBranchesOf(partner)} aria-label={t("partners.branches.manageLabel", { name: partner.name })}>
                          <MapPin className="size-4" />
                        </Button>
                        <Button variant="ghost" size="icon" onClick={() => setEditing(partner)} aria-label={t("partners.editLabel", { name: partner.name })}>
                          <Pencil className="size-4" />
                        </Button>
                        {partner.isActive ? (
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => setConfirm(partner)}
                            aria-label={t("partners.deactivateLabel", { name: partner.name })}
                            className="text-warning hover:bg-warning-soft"
                          >
                            <PowerOff className="size-4" />
                          </Button>
                        ) : (
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => activate(partner)}
                            loading={update.isPending && update.variables?.id === partner.id}
                            disabled={partner.branchCount === 0}
                            tooltip={partner.branchCount === 0 ? t("partners.setup.needsBranch") : undefined}
                            aria-label={t("partners.activateLabel", { name: partner.name })}
                          >
                            <RotateCcw className="size-4" />
                          </Button>
                        )}
                        <ChevronRight className="text-muted ms-1 size-4 self-center rtl:rotate-180" aria-hidden />
                      </div>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
            <Pagination page={page} pageSize={pageSize} total={data.total} onPageChange={setPage} onPageSizeChange={setPageSize} />
          </>
        )}
      </Panel>

      <PartnerDialog open={editing !== undefined} partner={editing ?? null} onClose={() => setEditing(undefined)} onAdded={open} />
      <BranchesDialog partner={branchesOf} onClose={() => setBranchesOf(null)} />

      {confirm && (
        <Dialog
          open
          onClose={() => setConfirm(null)}
          title={t("partners.deactivateDialog.title", { name: confirm.name })}
          description={t("partners.deactivateDialog.body", { count: confirm.offerCount })}
          closeLabel={t("common.close")}
        >
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setConfirm(null)}>
              {t("common.cancel")}
            </Button>
            <Button variant="danger" loading={deactivate.isPending} onClick={runDeactivate}>
              {t("partners.deactivateDialog.confirm")}
            </Button>
          </div>
        </Dialog>
      )}
    </>
  );
}
