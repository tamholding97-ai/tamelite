"use client";

import { useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { AlertCircle, MapPinned, Pencil, Plus, PowerOff, RotateCcw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Pagination } from "@/components/ui/pagination";
import { Panel } from "@/components/ui/panel";
import { SortableTh } from "@/components/ui/sortable-th";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { StatusTabs } from "@/components/ui/status-tabs";
import { Table, Td, Th } from "@/components/ui/table";
import { useErrorMessage } from "@/hooks/use-error-message";
import { Link, useRouter } from "@/i18n/navigation";
import { useLocations, useRemoveLocation, useUpdateLocation } from "../hooks/use-locations";
import { LocationDialog } from "./location-dialog";

// A click on a row opens the location, except on its buttons and links (and in a dialog)
const isControl = (e) => Boolean(e.target.closest("button, a, input, select, [role=dialog]"));

// Popular Locations: malls, areas, hotels... A branch can belong to one (its form's dropdown).
// A row opens the location's page (its branches, grouped by partner).
export function LocationsView() {
  const t = useTranslations();
  const router = useRouter();
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  const [status, setStatus] = useState("active");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [sort, setSort] = useState({ by: "name", dir: "asc" });
  const onSort = (column) => {
    setSort((current) => ({ by: column, dir: current.by === column && current.dir === "asc" ? "desc" : "asc" }));
    setPage(1);
  };
  const sortProps = { sort, onSort };
  const { data, isPending, isError, error, refetch } = useLocations({ status, search: search.trim(), page, pageSize, sortBy: sort.by, sortDir: sort.dir });
  const update = useUpdateLocation();
  const remove = useRemoveLocation();
  const [editing, setEditing] = useState(undefined); // undefined = closed, null = new, object = edit
  const [removing, setRemoving] = useState(null);

  const setActive = (location, isActive) =>
    update.mutate(
      { id: location.id, isActive },
      {
        onSuccess: () => toast.success(t(isActive ? "locations.activated" : "locations.deactivated", { name: location.name })),
        onError: (err) => toast.error(errorMessage(err)),
      },
    );
  const closeRemove = () => {
    remove.reset();
    setRemoving(null);
  };
  const confirmRemove = () =>
    remove.mutate(removing.id, {
      onSuccess: () => {
        toast.success(t("locations.removed", { name: removing.name }));
        closeRemove();
      },
      onError: (err) => toast.error(errorMessage(err)),
    });

  return (
    <>
      <PageHeader
        title={t("locations.title")}
        description={t("locations.description")}
        actions={
          <Button onClick={() => setEditing(null)}>
            <Plus className="size-4" aria-hidden />
            {t("locations.add")}
          </Button>
        }
      />

      <Panel>
        <div className="border-line flex flex-wrap items-center justify-between gap-3 border-b px-5 py-3">
          <StatusTabs
            label={t("locations.columns.status")}
            value={status}
            onChange={(v) => {
              setStatus(v);
              setPage(1);
            }}
            options={["active", "inactive"].map((value) => ({
              value,
              label: data?.counts ? `${t(`locations.${value}`)} (${format.number(data.counts[value])})` : t(`locations.${value}`),
            }))}
          />
          <Input
            type="search"
            className="w-64"
            placeholder={t("locations.search")}
            aria-label={t("locations.search")}
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
          />
        </div>
        {isPending ? (
          <div className="grid h-48 place-items-center">
            <Spinner label={t("common.loading")} />
          </div>
        ) : isError ? (
          <StateMessage
            icon={AlertCircle}
            title={t("locations.loadFailed")}
            description={errorMessage(error)}
            action={
              <Button variant="secondary" onClick={() => refetch()}>
                {t("common.retry")}
              </Button>
            }
          />
        ) : data.items.length === 0 ? (
          <StateMessage
            icon={MapPinned}
            title={t("locations.empty")}
            description={t("locations.emptyHint")}
            action={status === "active" && !search ? <Button onClick={() => setEditing(null)}>{t("locations.add")}</Button> : undefined}
          />
        ) : (
          <>
            <Table className="min-w-[760px]">
              <thead>
                <tr>
                  <SortableTh column="name" {...sortProps}>
                    {t("locations.columns.name")}
                  </SortableTh>
                  <SortableTh column="branches" {...sortProps} className="text-end">
                    {t("locations.columns.branches")}
                  </SortableTh>
                  <Th>{t("locations.columns.status")}</Th>
                  <SortableTh column="updatedAt" {...sortProps}>
                    {t("locations.columns.updated")}
                  </SortableTh>
                  <Th className="w-px">
                    <span className="sr-only">{t("common.actions")}</span>
                  </Th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((l) => (
                  <tr key={l.id} onClick={(e) => !isControl(e) && router.push(`/popular-locations/${l.id}`)} className="hover:bg-paper/50 cursor-pointer">
                    <Td>
                      <div className="flex items-center gap-3">
                        {l.picture?.urls?.small ? (
                          // eslint-disable-next-line @next/next/no-img-element -- uploaded media, already resized
                          <img src={l.picture.urls.small} alt="" className="border-line size-10 rounded-md border object-cover" />
                        ) : (
                          <span className="bg-brand-soft/60 text-brand grid size-10 place-items-center rounded-md">
                            <MapPinned className="size-5" aria-hidden />
                          </span>
                        )}
                        <div>
                          <Link href={`/popular-locations/${l.id}`} className="text-ink font-medium hover:underline">
                            {l.nameEn}
                          </Link>
                          <p className="text-muted text-[13px]" dir="rtl" lang="ar">
                            {l.nameAr}
                          </p>
                        </div>
                      </div>
                    </Td>
                    <Td className="text-end tabular-nums">{format.number(l.branchCount)}</Td>
                    <Td>
                      <Badge tone={l.isActive ? "success" : "neutral"} dot>
                        {l.isActive ? t("locations.active") : t("locations.inactive")}
                      </Badge>
                    </Td>
                    <Td className="text-muted text-[13px] whitespace-nowrap">
                      {format.dateTime(new Date(l.updatedAt), { dateStyle: "medium" })}
                      {l.updatedBy && <p className="text-[12px]">{l.updatedBy}</p>}
                    </Td>
                    <Td>
                      <div className="flex justify-end gap-1">
                        <Button variant="ghost" size="icon" onClick={() => setEditing(l)} aria-label={t("locations.editLabel", { name: l.name })}>
                          <Pencil className="size-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => setActive(l, !l.isActive)}
                          loading={update.isPending && update.variables?.id === l.id}
                          aria-label={t(l.isActive ? "locations.deactivateLabel" : "locations.activateLabel", { name: l.name })}
                          className={l.isActive ? "text-warning hover:bg-warning-soft" : undefined}
                        >
                          {l.isActive ? <PowerOff className="size-4" /> : <RotateCcw className="size-4" />}
                        </Button>
                        <Button variant="ghost" size="icon" onClick={() => setRemoving(l)} aria-label={t("locations.removeLabel", { name: l.name })} className="text-danger hover:bg-danger-soft">
                          <Trash2 className="size-4" />
                        </Button>
                      </div>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
            <Pagination
              className="border-line border-t px-5 py-3"
              page={page}
              pageSize={pageSize}
              total={data.total}
              onPageChange={setPage}
              onPageSizeChange={(size) => {
                setPageSize(size);
                setPage(1);
              }}
            />
          </>
        )}
      </Panel>

      <LocationDialog open={editing !== undefined} location={editing ?? null} onClose={() => setEditing(undefined)} />

      {removing && (
        <Dialog
          open
          onClose={closeRemove}
          title={t("locations.removeDialog.title", { name: removing.name })}
          description={t("locations.removeDialog.body", { count: removing.branchCount })}
          closeLabel={t("common.close")}
        >
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={closeRemove} disabled={remove.isPending}>
              {t("common.cancel")}
            </Button>
            <Button variant="danger" onClick={confirmRemove} loading={remove.isPending}>
              {t("locations.removeDialog.submit")}
            </Button>
          </div>
        </Dialog>
      )}
    </>
  );
}
