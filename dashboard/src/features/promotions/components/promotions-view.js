"use client";

import { useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { AlertCircle, ImageOff, Image as ImageIcon, Pencil, Plus, PowerOff, RotateCcw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Pagination } from "@/components/ui/pagination";
import { SortableTh } from "@/components/ui/sortable-th";
import { Panel } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { StatusTabs } from "@/components/ui/status-tabs";
import { Table, Td, Th } from "@/components/ui/table";
import { useErrorMessage } from "@/hooks/use-error-message";
import { Link } from "@/i18n/navigation";
import { usePromotions, useRemovePromotion, useUpdatePromotion } from "../hooks/use-promotions";
import { PromotionDialog } from "./promotion-dialog";

const STATES = ["", "live", "scheduled", "ended", "inactive"];
const TONE = { live: "success", scheduled: "brand", ended: "neutral", inactive: "neutral" };

// Partner Promotions: pictures for active partners, shown in the app between their dates
export function PromotionsView() {
  const t = useTranslations();
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  // Opens on Live: what members see in the app now
  const [state, setState] = useState("live");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  // Every column sorts; by default live first, then scheduled, inactive, ended
  const [sort, setSort] = useState({ by: "state", dir: "asc" });
  const onSort = (column) => {
    setSort((current) => ({ by: column, dir: current.by === column && current.dir === "asc" ? "desc" : "asc" }));
    setPage(1);
  };
  const sortProps = { sort, onSort };
  const { data, isPending, isError, error, refetch } = usePromotions({ state, page, pageSize, sortBy: sort.by, sortDir: sort.dir });
  const update = useUpdatePromotion();
  const remove = useRemovePromotion();
  const [editing, setEditing] = useState(undefined); // undefined = closed, null = new, object = edit
  const [removing, setRemoving] = useState(null);

  const day = (iso) => format.dateTime(new Date(`${iso}T00:00:00`), { dateStyle: "medium" });
  const setActive = (promotion, isActive) =>
    update.mutate(
      { id: promotion.id, isActive },
      {
        onSuccess: () => toast.success(t(isActive ? "promotions.activated" : "promotions.deactivated", { name: promotion.name })),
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
        toast.success(t("promotions.removed", { name: removing.name }));
        closeRemove();
      },
      onError: (err) => toast.error(errorMessage(err)),
    });

  const counts = data?.counts;
  const all = counts ? counts.live + counts.scheduled + counts.ended + counts.inactive : 0;

  return (
    <>
      <PageHeader
        title={t("promotions.title")}
        description={t("promotions.description")}
        actions={
          <Button onClick={() => setEditing(null)}>
            <Plus className="size-4" aria-hidden />
            {t("promotions.add")}
          </Button>
        }
      />

      <Panel>
        <div className="border-line border-b px-5 py-3">
          <StatusTabs
            label={t("promotions.columns.status")}
            value={state}
            onChange={(v) => {
              setState(v);
              setPage(1);
            }}
            options={STATES.map((value) => ({
              value,
              label: counts ? `${t(`promotions.states.${value || "all"}`)} (${format.number(value ? counts[value] : all)})` : t(`promotions.states.${value || "all"}`),
              tooltip: value ? t(`promotions.stateHints.${value}`) : undefined,
            }))}
          />
        </div>
        {isPending ? (
          <div className="grid h-48 place-items-center">
            <Spinner label={t("common.loading")} />
          </div>
        ) : isError ? (
          <StateMessage
            icon={AlertCircle}
            title={t("promotions.loadFailed")}
            description={errorMessage(error)}
            action={
              <Button variant="secondary" onClick={() => refetch()}>
                {t("common.retry")}
              </Button>
            }
          />
        ) : data.items.length === 0 ? (
          <StateMessage
            icon={ImageIcon}
            title={t("promotions.empty")}
            description={t("promotions.emptyHint")}
            action={state === "" || state === "live" ? <Button onClick={() => setEditing(null)}>{t("promotions.add")}</Button> : undefined}
          />
        ) : (
          <>
            <Table className="min-w-[900px]">
              <thead>
                <tr>
                  <SortableTh column="picture" {...sortProps} className="w-px whitespace-nowrap">
                    {t("promotions.columns.picture")}
                  </SortableTh>
                  <SortableTh column="partner" {...sortProps}>
                    {t("promotions.columns.partner")}
                  </SortableTh>
                  <SortableTh column="startsOn" {...sortProps}>
                    {t("promotions.columns.startsOn")}
                  </SortableTh>
                  <SortableTh column="endsOn" {...sortProps}>
                    {t("promotions.columns.endsOn")}
                  </SortableTh>
                  <SortableTh column="state" {...sortProps}>
                    {t("promotions.columns.status")}
                  </SortableTh>
                  <SortableTh column="updatedAt" {...sortProps}>
                    {t("promotions.columns.updated")}
                  </SortableTh>
                  <Th className="w-px">
                    <span className="sr-only">{t("common.actions")}</span>
                  </Th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((p) => (
                  <tr key={p.id} className="hover:bg-paper/50">
                    <Td>
                      {p.picture?.urls?.small ? (
                        // eslint-disable-next-line @next/next/no-img-element -- uploaded media, already resized
                        <img src={p.picture.urls.small} alt="" className="border-line h-14 w-28 rounded-md border object-cover" />
                      ) : (
                        <span className="bg-warning-soft text-warning grid h-14 w-28 place-items-center rounded-md" title={t("promotions.noPicture")}>
                          <ImageOff className="size-5" aria-hidden />
                        </span>
                      )}
                    </Td>
                    <Td>
                      {p.partner ? (
                        <>
                          <Link href={`/partners/${p.partner.id}`} className="text-ink hover:text-brand font-medium hover:underline">
                            {p.partner.name}
                          </Link>
                          {!p.partner.isActive && <p className="text-warning text-[13px]">{t("promotions.partnerInactiveHint")}</p>}
                        </>
                      ) : (
                        <>
                          <p className="text-ink flex flex-wrap items-center gap-2 font-medium">
                            {p.name}
                            <Badge tone="neutral">{t("promotions.otherBadge")}</Badge>
                          </p>
                          {p.linkUrl ? (
                            <a href={p.linkUrl} target="_blank" rel="noreferrer" className="text-brand block max-w-64 truncate text-[12.5px] hover:underline" dir="ltr">
                              {p.linkUrl.replace(/^https:\/\//, "")}
                            </a>
                          ) : (
                            <p className="text-muted text-[12.5px]">{t("promotions.noLink")}</p>
                          )}
                        </>
                      )}
                    </Td>
                    <Td className="whitespace-nowrap text-[13px]">{day(p.startsOn)}</Td>
                    <Td className="whitespace-nowrap text-[13px]">{day(p.endsOn)}</Td>
                    <Td>
                      <div className="flex flex-col items-start gap-1">
                        <Badge tone={TONE[p.state]} dot>
                          {t(`promotions.states.${p.state}`)}
                        </Badge>
                        {p.state === "live" && !p.isShownInApp && <span className="text-warning text-[12px]">{t("promotions.notShown")}</span>}
                      </div>
                    </Td>
                    <Td className="text-muted text-[13px] whitespace-nowrap">
                      {format.dateTime(new Date(p.updatedAt), { dateStyle: "medium" })}
                      {p.updatedBy && <p className="text-[12px]">{p.updatedBy}</p>}
                    </Td>
                    <Td>
                      <div className="flex justify-end gap-1">
                        <Button variant="ghost" size="icon" onClick={() => setEditing(p)} aria-label={t("promotions.editLabel", { name: p.name })}>
                          <Pencil className="size-4" />
                        </Button>
                        {p.isActive ? (
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => setActive(p, false)}
                            loading={update.isPending && update.variables?.id === p.id}
                            aria-label={t("promotions.deactivateLabel", { name: p.name })}
                            className="text-warning hover:bg-warning-soft"
                          >
                            <PowerOff className="size-4" />
                          </Button>
                        ) : (
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => setActive(p, true)}
                            loading={update.isPending && update.variables?.id === p.id}
                            disabled={p.state === "ended"}
                            tooltip={p.state === "ended" ? t("promotions.endedHint") : undefined}
                            aria-label={t("promotions.activateLabel", { name: p.name })}
                          >
                            <RotateCcw className="size-4" />
                          </Button>
                        )}
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => setRemoving(p)}
                          aria-label={t("promotions.removeLabel", { name: p.name })}
                          className="text-danger hover:bg-danger-soft"
                        >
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

      <PromotionDialog open={editing !== undefined} promotion={editing ?? null} onClose={() => setEditing(undefined)} />

      {removing && (
        <Dialog open onClose={closeRemove} title={t("promotions.removeDialog.title", { name: removing.name })} description={t("promotions.removeDialog.body")} closeLabel={t("common.close")}>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={closeRemove} disabled={remove.isPending}>
              {t("common.cancel")}
            </Button>
            <Button variant="danger" onClick={confirmRemove} loading={remove.isPending}>
              {t("promotions.removeDialog.submit")}
            </Button>
          </div>
        </Dialog>
      )}
    </>
  );
}
