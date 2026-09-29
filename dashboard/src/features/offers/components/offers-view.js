"use client";

import { useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";
import { AlertCircle, Heart, ImageOff, Pencil, Percent, Plus, PowerOff, RotateCcw, Search } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input, Select } from "@/components/ui/input";
import { Pagination, usePagination } from "@/components/ui/pagination";
import { Panel } from "@/components/ui/panel";
import { SortableTh } from "@/components/ui/sortable-th";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { StatusTabs } from "@/components/ui/status-tabs";
import { Table, Td, Th } from "@/components/ui/table";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useErrorMessage } from "@/hooks/use-error-message";
import { useCategories } from "@/features/categories/hooks/use-categories";
import { usePartnerOptions } from "@/features/partners/hooks/use-partners";
import { useDeactivateOffer, useOffers, useUpdateOffer } from "../hooks/use-offers";
import { OfferDialog } from "./offer-dialog";

/** Live in the app, or why not (ended, starts later, partner / category off). */
function OfferState({ offer }) {
  const t = useTranslations("offers.state");
  if (offer.isExpired) return <Badge tone="neutral" dot>{t("ended")}</Badge>;
  if (!offer.isActive) return <Badge tone="neutral" dot>{t("inactive")}</Badge>;
  if (offer.isUpcoming) return <Badge tone="brand" dot>{t("upcoming")}</Badge>;
  if (!offer.partner.isActive) return <Badge tone="warning" dot>{t("partnerOff")}</Badge>;
  if (!offer.category?.isShown) return <Badge tone="warning" dot>{t("categoryOff")}</Badge>;
  return <Badge tone="success" dot>{t("live")}</Badge>;
}

/**
 * Offers & Discounts: every offer with its partner, category, prices and dates. Active / inactive
 * tabs, filters by category (with everything under it) and partner, and a search. Never deleted.
 */
export function OffersView() {
  const t = useTranslations();
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  const params = useSearchParams();
  const [tab, setTab] = useState("active");
  const [search, setSearch] = useState("");
  const [categoryId, setCategoryId] = useState(params.get("category") ?? "");
  const [partnerId, setPartnerId] = useState(params.get("partner") ?? "");
  const [sort, setSort] = useState({ by: "createdAt", dir: "desc" });
  const debounced = useDebouncedValue(search);
  const { page, setPage, pageSize, setPageSize, resetPage } = usePagination("offers", 20);
  const { data, isPending, isError, error, isFetching, refetch } = useOffers({
    status: tab,
    search: debounced || undefined,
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
  const deactivate = useDeactivateOffer();
  const [editing, setEditing] = useState(undefined); // undefined = closed, null = new, object = edit
  const [confirm, setConfirm] = useState(null);
  // A new offer starts in the category / partner being looked at (one object, so the form isn't reset while typing)
  const defaults = useMemo(() => ({ categoryId, partnerId }), [categoryId, partnerId]);

  const money = (amount, currency) => format.number(amount, { style: "currency", currency, maximumFractionDigits: 2 });
  const onSort = (column) => {
    setSort((current) => ({ by: column, dir: current.by === column && current.dir === "desc" ? "asc" : "desc" }));
    resetPage();
  };
  const filter = (set) => (e) => {
    set(e.target.value);
    resetPage();
  };
  const filtered = Boolean(debounced || categoryId || partnerId);

  const activate = (offer) => {
    // An ended offer needs a new end date first
    if (offer.isExpired) {
      toast.info(t("offers.endedChangeDate"));
      return setEditing(offer);
    }
    update.mutate(
      { id: offer.id, isActive: true },
      { onSuccess: () => toast.success(t("offers.activated", { name: offer.title })), onError: (err) => toast.error(errorMessage(err)) },
    );
  };
  const runDeactivate = () =>
    deactivate.mutate(confirm.id, {
      onSuccess: () => {
        toast.success(t("offers.deactivateDialog.done", { name: confirm.title }));
        setConfirm(null);
      },
      onError: (err) => toast.error(errorMessage(err)),
    });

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
          {isFetching && !isPending && <Spinner />}
        </div>
        <div className="border-line flex flex-wrap items-center gap-3 border-b px-5 py-3">
          <div className="relative min-w-56 flex-1">
            <Search className="text-muted pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2" aria-hidden />
            <Input
              type="search"
              value={search}
              onChange={filter(setSearch)}
              placeholder={t("offers.search")}
              aria-label={t("offers.search")}
              className="ps-9"
            />
          </div>
          <Select value={categoryId} onChange={filter(setCategoryId)} aria-label={t("offers.columns.category")} className="w-auto min-w-48">
            <option value="">{t("offers.allCategories")}</option>
            {(categories?.items ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {`${"— ".repeat(c.depth)}${c.name}`}
              </option>
            ))}
          </Select>
          <Select value={partnerId} onChange={filter(setPartnerId)} aria-label={t("offers.columns.partner")} className="w-auto min-w-44">
            <option value="">{t("offers.allPartners")}</option>
            {(partners ?? []).map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
          {filtered && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setSearch("");
                setCategoryId("");
                setPartnerId("");
                resetPage();
              }}
            >
              {t("offers.clearFilters")}
            </Button>
          )}
        </div>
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
            <Table className="min-w-[1080px]">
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
                  <Th>{t("offers.columns.state")}</Th>
                  <Th className="w-px">
                    <span className="sr-only">{t("common.actions")}</span>
                  </Th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((offer) => (
                  <tr key={offer.id} className="hover:bg-paper/50">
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
                    <Td className="text-[13px]">{offer.category ? offer.category.path.join(" › ") : "—"}</Td>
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

      <OfferDialog
        open={editing !== undefined}
        offer={editing ?? null}
        defaults={editing === null ? defaults : undefined}
        onClose={() => setEditing(undefined)}
      />

      {confirm && (
        <Dialog
          open
          onClose={() => setConfirm(null)}
          title={t("offers.deactivateDialog.title", { name: confirm.title })}
          description={t("offers.deactivateDialog.body", { count: confirm.likes })}
          closeLabel={t("common.close")}
        >
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setConfirm(null)}>
              {t("common.cancel")}
            </Button>
            <Button variant="danger" loading={deactivate.isPending} onClick={runDeactivate}>
              {t("offers.deactivateDialog.confirm")}
            </Button>
          </div>
        </Dialog>
      )}
    </>
  );
}
