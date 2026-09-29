"use client";

import { useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { AlertCircle, Building2, MapPin, MapPinOff, Pencil, Plus, PowerOff, RotateCcw, Search } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Pagination, usePagination } from "@/components/ui/pagination";
import { Panel } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { StatusTabs } from "@/components/ui/status-tabs";
import { Table, Td, Th } from "@/components/ui/table";
import { Link } from "@/i18n/navigation";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useErrorMessage } from "@/hooks/use-error-message";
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

/**
 * Partners: the shops, restaurants and venues that give the offers. Active / inactive tabs; never
 * deleted (inactive hides their offers in the app).
 */
export function PartnersView() {
  const t = useTranslations();
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  const [tab, setTab] = useState("active");
  const [search, setSearch] = useState("");
  const debounced = useDebouncedValue(search);
  const { page, setPage, pageSize, setPageSize, resetPage } = usePagination("partners", 20);
  const { data, isPending, isError, error, isFetching, refetch } = usePartners({ status: tab, search: debounced || undefined, page, pageSize });
  const update = useUpdatePartner();
  const deactivate = useDeactivatePartner();
  const [editing, setEditing] = useState(undefined); // undefined = closed, null = new, object = edit
  const [confirm, setConfirm] = useState(null);
  const [branchesOf, setBranchesOf] = useState(null);

  const activate = (partner) =>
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
          <div className="relative ms-auto min-w-56 flex-1 sm:max-w-xs">
            <Search className="text-muted pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2" aria-hidden />
            <Input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                resetPage();
              }}
              placeholder={t("partners.search")}
              aria-label={t("partners.search")}
              className="ps-9"
            />
          </div>
          {isFetching && !isPending && <Spinner />}
        </div>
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
            title={t(debounced ? "partners.noMatch" : tab === "active" ? "partners.empty" : "partners.emptyInactive")}
            description={debounced ? undefined : t(tab === "active" ? "partners.emptyHint" : "partners.emptyInactiveHint")}
          />
        ) : (
          <>
            <Table className="min-w-[720px]">
              <thead>
                <tr>
                  <Th>{t("partners.columns.partner")}</Th>
                  <Th>{t("partners.columns.branches")}</Th>
                  <Th>{t("partners.columns.phone")}</Th>
                  <Th className="text-end">{t("partners.columns.offers")}</Th>
                  <Th className="w-px">
                    <span className="sr-only">{t("common.actions")}</span>
                  </Th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((partner) => (
                  <tr key={partner.id} className="hover:bg-paper/50">
                    <Td>
                      <div className="flex items-center gap-3">
                        <PartnerLogo partner={partner} />
                        <p className="font-medium">{partner.name}</p>
                      </div>
                    </Td>
                    <Td>
                      <BranchesCell partner={partner} onOpen={() => setBranchesOf(partner)} />
                    </Td>
                    <Td className="text-[13px]">
                      <span dir="ltr">{partner.phone ?? "—"}</span>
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
                            aria-label={t("partners.activateLabel", { name: partner.name })}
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

      <PartnerDialog open={editing !== undefined} partner={editing ?? null} onClose={() => setEditing(undefined)} onAdded={setBranchesOf} />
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
