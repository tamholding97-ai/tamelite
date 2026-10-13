"use client";

import { useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";
import { AlertCircle, Heart, ImageOff, Pencil, Percent, Plus, PowerOff, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { CategorySelect } from "@/components/ui/category-select";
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
import { useErrorMessage } from "@/hooks/use-error-message";
import { useRouter } from "@/i18n/navigation";
import { useCategories } from "@/features/categories/hooks/use-categories";
import { usePartnerOptions } from "@/features/partners/hooks/use-partners";
import { useOffers, useUpdateOffer } from "../hooks/use-offers";
import { DeactivateOfferDialog } from "./deactivate-offer-dialog";
import { OfferDialog } from "./offer-dialog";

/** Live in the app, or why not (ended, starts later, partner / category off). */
export function OfferState({ offer }) {
  const t = useTranslations("offers.state");
  if (offer.isExpired) return <Badge tone="neutral" dot>{t("ended")}</Badge>;
  if (!offer.isActive) return <Badge tone="neutral" dot>{t("inactive")}</Badge>;
  if (offer.isUpcoming) return <Badge tone="brand" dot>{t("upcoming")}</Badge>;
  if (!offer.partner.isActive) return <Badge tone="warning" dot>{t("partnerOff")}</Badge>;
  if (!offer.categories.some((c) => c.isShown)) return <Badge tone="warning" dot>{t("categoryOff")}</Badge>;
  return <Badge tone="success" dot>{t("live")}</Badge>;
}

const NO_FILTERS = { search: "", partnerId: "", categoryId: "" };
// A click on a row opens the offer, unless it was on a button / link in it
const isControl = (e) => Boolean(e.target.closest("button, a, input, select, [role=dialog]"));

/**
 * Offers & Discounts: every offer with its partner, category, prices and dates. Active / inactive
 * tabs, filters by category (with everything under it) and partner, and a search. Never deleted.
 */
export function OffersView() {
  const t = useTranslations();
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  const router = useRouter();
  const params = useSearchParams();
  const [tab, setTab] = useState("active");
  const [sort, setSort] = useState({ by: "createdAt", dir: "desc" });
  const { page, setPage, pageSize, setPageSize, resetPage } = usePagination("offers", 20);
  // Opened from a partner or a category: start filtered by it
  const filters = useFilters({ ...NO_FILTERS, categoryId: params.get("category") ?? "", partnerId: params.get("partner") ?? "" }, { onChange: resetPage });
  const f = filters.filters;
  const { search, categoryId, partnerId } = filters.applied;
  const { data, isPending, isError, error, isFetching, refetch } = useOffers({
    status: tab,
    search: search || undefined,
    categoryId: categoryId || undefined,
    partnerId: partnerId || undefined,
    page,
    pageSize,
    sortBy: sort.by,
    sortDir: sort.dir,
  });
  const { data: categories } = useCategories();
  const { data: partners } = usePartnerOptions();
  const update = useUpdateOffer();
  const [ask, askDialog] = useConfirm();
  const [editing, setEditing] = useState(undefined); // undefined = closed, null = new, object = edit
  const [confirm, setConfirm] = useState(null);
  // A new offer starts with the partner being looked at (one object, so the form isn't reset while typing)
  const defaults = useMemo(() => ({ partnerId: partnerId ?? "" }), [partnerId]);

  const money = (amount, currency) => format.number(amount, { style: "currency", currency, maximumFractionDigits: 2 });
  const onSort = (column) => {
    setSort((current) => ({ by: column, dir: current.by === column && current.dir === "desc" ? "asc" : "desc" }));
    resetPage();
  };
  const filtered = filters.activeCount > 0;

  const activate = async (offer) => {
    // An ended offer needs a new end date first
    if (offer.isExpired) {
      toast.info(t("offers.endedChangeDate"));
      return setEditing(offer);
    }
    if (!(await ask({ title: t("confirm.offerActivate.title", { name: offer.title }), description: t("confirm.offerActivate.description"), confirmLabel: t("confirm.activate") }))) return;
    update.mutate(
      { id: offer.id, isActive: true },
      { onSuccess: () => toast.success(t("offers.activated", { name: offer.title })), onError: (err) => toast.error(errorMessage(err)) },
    );
  };

  return (
    <>
      <PageHeader
        title={t("offers.title")}
        description={t("offers.description")}
        actions={
          <Button onClick={() => setEditing(null)}>
            <Plus className="size-4" aria-hidden />
            {t("offers.add.button")}
          </Button>
        }
      />
      <Panel>
        <div className="border-line flex flex-wrap items-center gap-3 border-b px-5 py-3">
          <StatusTabs
            label={t("offers.columns.status")}
            value={tab}
            onChange={(value) => {
              setTab(value);
              resetPage();
            }}
            options={["active", "inactive"].map((value) => ({
              value,
              label: data ? `${t(`offers.${value}`)} (${format.number(data.counts[value])})` : t(`offers.${value}`),
            }))}
          />
          <div className="ms-auto flex items-center gap-3">
            {isFetching && !isPending && <Spinner />}
            <FiltersButton open={filters.open} onToggle={filters.toggle} count={filters.activeCount} controls="offer-filters" />
          </div>
        </div>
        <FilterPanel
          id="offer-filters"
          open={filters.open}
          onClear={() => {
            filters.clear();
            filters.set("categoryId")({ target: { value: "" } });
            filters.set("partnerId")({ target: { value: "" } });
          }}
          canClear={filtered}
        >
          <Field label={t("offers.filters.title")} htmlFor="of-search">
            <Input id="of-search" type="search" value={f.search} onChange={filters.set("search")} placeholder={t("offers.search")} />
          </Field>
          <Field label={t("offers.columns.partner")} htmlFor="of-partner">
            <Select id="of-partner" value={f.partnerId} onChange={filters.set("partnerId")}>
              <option value="">{t("offers.allPartners")}</option>
              {(partners ?? []).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("offers.columns.category")} htmlFor="of-category">
            <CategorySelect
              id="of-category"
              items={categories?.items ?? []}
              value={f.categoryId}
              onChange={(value) => filters.set("categoryId")({ target: { value } })}
              anyLabel={t("offers.allCategories")}
            />
          </Field>
        </FilterPanel>
        {isPending ? (
          <div className="grid h-48 place-items-center">
            <Spinner label={t("common.loading")} />
          </div>
        ) : isError ? (
          <StateMessage
            icon={AlertCircle}
            title={t("offers.loadFailed")}
            description={errorMessage(error)}
            action={
              <Button variant="secondary" onClick={() => refetch()}>
                {t("common.retry")}
              </Button>
            }
          />
        ) : data.items.length === 0 ? (
          <StateMessage
            icon={Percent}
            title={t(filtered ? "offers.noMatch" : tab === "active" ? "offers.empty" : "offers.emptyInactive")}
            description={filtered ? undefined : t(tab === "active" ? "offers.emptyHint" : "offers.emptyInactiveHint")}
          />
        ) : (
          <>
            <Table className="min-w-[1240px]">
              <thead>
                <tr>
                  <SortableTh column="title" sort={sort} onSort={onSort}>
                    {t("offers.columns.offer")}
                  </SortableTh>
                  <Th>{t("offers.columns.category")}</Th>
                  <SortableTh column="offerPrice" sort={sort} onSort={onSort} className="text-end">
                    {t("offers.columns.price")}
                  </SortableTh>
                  <SortableTh column="validTo" sort={sort} onSort={onSort}>
                    {t("offers.columns.dates")}
                  </SortableTh>
                  <SortableTh column="likes" sort={sort} onSort={onSort} className="text-end">
                    {t("offers.columns.likes")}
                  </SortableTh>
                  <SortableTh column="views" sort={sort} onSort={onSort} className="text-end">
                    {t("offers.columns.views")}
                  </SortableTh>
                  <SortableTh column="redemptions" sort={sort} onSort={onSort} className="text-end">
                    {t("offers.columns.redemptions")}
                  </SortableTh>
                  <Th>{t("offers.columns.state")}</Th>
                  <Th className="w-px">
                    <span className="sr-only">{t("common.actions")}</span>
                  </Th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((offer) => (
                  <tr
                    key={offer.id}
                    onClick={(e) => !isControl(e) && router.push(`/offers/${offer.id}`)}
                    className="hover:bg-paper/50 cursor-pointer"
                  >
                    <Td>
                      <div className="flex items-center gap-3">
                        <span className="bg-paper grid h-12 w-20 shrink-0 place-items-center overflow-hidden rounded-lg">
                          {offer.cover ? (
                            // eslint-disable-next-line @next/next/no-img-element -- uploaded pictures come from the API's media address
                            <img src={offer.cover.urls.small} alt="" className="size-full object-cover" />
                          ) : (
                            <ImageOff className="text-muted size-4" aria-label={t("offers.noPicture")} />
                          )}
                        </span>
                        <div className="min-w-0">
                          <p className="max-w-xs truncate font-medium" title={offer.title}>
                            {offer.title}
                          </p>
                          <p className="text-muted text-[13px]">
                            {offer.partner.name}
                            {" · "}
                            {offer.allBranches ? t("offers.fields.allBranches") : offer.branches.map((b) => b.name).join(", ")}
                          </p>
                        </div>
                      </div>
                    </Td>
                    <Td className="text-[13px]">
                      {offer.categories.length === 0
                        ? "—"
                        : offer.categories.map((c) => (
                            <p key={c.id} className={c.isShown ? undefined : "text-muted line-through"}>
                              {c.path.join(" › ")}
                            </p>
                          ))}
                    </Td>
                    <Td className="text-end whitespace-nowrap tabular-nums">
                      {offer.offerPrice === null ? (
                        <span className="text-muted">—</span>
                      ) : (
                        <>
                          <p>
                            <span className="text-muted me-1.5 text-[13px] line-through">{money(offer.originalPrice, offer.currency)}</span>
                            <span className="font-semibold">{money(offer.offerPrice, offer.currency)}</span>
                          </p>
                          <p className="text-success text-xs">{t("offers.save", { amount: money(offer.savings, offer.currency) })}</p>
                        </>
                      )}
                    </Td>
                    <Td className="text-[13px] whitespace-nowrap">
                      {offer.validFrom || offer.validTo ? (
                        <>
                          {offer.validFrom ? format.dateTime(new Date(`${offer.validFrom}T00:00:00`), { dateStyle: "medium" }) : t("offers.now")}
                          {" – "}
                          {offer.validTo ? format.dateTime(new Date(`${offer.validTo}T00:00:00`), { dateStyle: "medium" }) : t("offers.noEnd")}
                        </>
                      ) : (
                        <span className="text-muted">{t("offers.always")}</span>
                      )}
                    </Td>
                    <Td className="text-end tabular-nums">
                      <span className="inline-flex items-center gap-1">
                        <Heart className="text-muted size-3.5" aria-hidden />
                        {format.number(offer.likes)}
                      </span>
                    </Td>
                    <Td className="text-end tabular-nums">{format.number(offer.views)}</Td>
                    <Td className="text-end tabular-nums whitespace-nowrap">
                      {format.number(offer.redemptions)}
                      {/* Conversion: of the members' views, how many led to a use */}
                      {offer.views > 0 && (
                        <p className="text-muted text-xs" title={t("offers.conversionHint")}>
                          {format.number(offer.redemptions / offer.views, { style: "percent", maximumFractionDigits: 1 })}
                        </p>
                      )}
                    </Td>
                    <Td className="whitespace-nowrap">
                      <OfferState offer={offer} />
                    </Td>
                    <Td>
                      <div className="flex justify-end gap-1">
                        <Button variant="ghost" size="icon" onClick={() => setEditing(offer)} aria-label={t("offers.editLabel", { name: offer.title })}>
                          <Pencil className="size-4" />
                        </Button>
                        {offer.isActive ? (
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => setConfirm(offer)}
                            aria-label={t("offers.deactivateLabel", { name: offer.title })}
                            className="text-warning hover:bg-warning-soft"
                          >
                            <PowerOff className="size-4" />
                          </Button>
                        ) : (
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => activate(offer)}
                            loading={update.isPending && update.variables?.id === offer.id}
                            aria-label={t("offers.activateLabel", { name: offer.title })}
                          >
                            <RotateCcw className="size-4" />
                          </Button>
                        )}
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

      {askDialog}
      <OfferDialog
        open={editing !== undefined}
        offer={editing ?? null}
        defaults={editing === null ? defaults : undefined}
        onClose={() => setEditing(undefined)}
      />

      <DeactivateOfferDialog offer={confirm} onClose={() => setConfirm(null)} />
    </>
  );
}
