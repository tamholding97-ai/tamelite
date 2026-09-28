"use client";

import { useMemo, useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { AlertCircle, ArrowDown, ArrowUp, FolderTree, Pencil, Plus, PowerOff, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Panel } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { StatusTabs } from "@/components/ui/status-tabs";
import { Table, Td, Th } from "@/components/ui/table";
import { useErrorMessage } from "@/hooks/use-error-message";
import { Link } from "@/i18n/navigation";
import { useAuth } from "@/features/auth/auth-provider";
import { useCategories, useDeactivateCategory, useReorderCategories, useTopScreens, useUpdateCategory } from "../hooks/use-categories";
import { CategoryDialog } from "./category-dialog";
import { descendants, PlansCell, UsageCell } from "./category-cells";

/**
 * Categories: the main (top-level) categories. Sub-categories are managed in the Sub-categories
 * menu. Each one is open to every plan or fewer; members' most-opened ones come first in the app.
 * "Delete" makes a category inactive (with everything under it); nothing is removed.
 */
export function CategoriesView() {
  const t = useTranslations();
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  const { can } = useAuth();
  const canManage = can("categories.manage");
  const { data, isPending, isError, error, refetch } = useCategories();
  const { data: screens } = useTopScreens();
  const update = useUpdateCategory();
  const deactivate = useDeactivateCategory();
  const reorder = useReorderCategories();

  const [tab, setTab] = useState("active");
  const [dialog, setDialog] = useState(null); // { mode, category } | { mode, parentId }
  const [confirm, setConfirm] = useState(null); // category to deactivate

  const items = useMemo(() => data?.items ?? [], [data]);
  const planCount = data?.plans.length ?? 0;
  const mains = items.filter((c) => c.depth === 0);
  const active = mains.filter((c) => c.isActive);
  const inactive = mains.filter((c) => !c.isActive);
  const subCount = (c) => descendants(c.id, items).filter((d) => d.isActive).length;

  // Swap with the next active main category above / below
  const move = (c, step) => {
    const shownIds = active.map((s) => s.id);
    const target = shownIds[shownIds.indexOf(c.id) + step];
    if (!target) return;
    const ids = mains.map((s) => s.id);
    const i = ids.indexOf(c.id);
    const j = ids.indexOf(target);
    [ids[i], ids[j]] = [ids[j], ids[i]];
    reorder.mutate({ parentId: null, ids }, { onError: (err) => toast.error(errorMessage(err)) });
  };
  const activate = (c) =>
    update.mutate(
      { id: c.id, isActive: true },
      { onSuccess: () => toast.success(t("categories.activated", { name: c.name })), onError: (err) => toast.error(errorMessage(err)) },
    );
  const runDeactivate = () =>
    deactivate.mutate(confirm.id, {
      onSuccess: () => {
        toast.success(t("categories.deactivateDialog.done", { name: confirm.name }));
        setConfirm(null);
      },
      onError: (err) => toast.error(errorMessage(err)),
    });

  const list = tab === "active" ? active : inactive;

  return (
    <>
      <PageHeader
        title={t("categories.title")}
        description={t("categories.description")}
        actions={
          <div className="flex flex-wrap items-center gap-3">
            <Link href="/sub-categories" className="text-brand text-sm font-medium hover:underline">
              {t("categories.goToSub")}
            </Link>
            {canManage && (
              <Button onClick={() => setDialog({ mode: "main" })}>
                <Plus className="size-4" aria-hidden />
                {t("categories.add.button")}
              </Button>
            )}
          </div>
        }
      />

      {screens?.length > 0 && (
        <div className="mb-5 flex flex-wrap items-center gap-2 text-[13px]">
          <span className="text-muted">{t("categories.topScreens")}</span>
          {screens.slice(0, 8).map((s) => (
            <span key={s.screen} className="border-line bg-surface rounded-full border px-2.5 py-0.5" dir="ltr">
              {s.screen} <span className="text-muted">×{format.number(s.opens)}</span>
            </span>
          ))}
        </div>
      )}

      <Panel>
        <div className="border-line border-b px-5 py-3">
          <StatusTabs
            label={t("categories.columns.status")}
            value={tab}
            onChange={setTab}
            options={[
              { value: "active", label: data ? `${t("categories.active")} (${format.number(active.length)})` : t("categories.active") },
              { value: "inactive", label: data ? `${t("categories.inactive")} (${format.number(inactive.length)})` : t("categories.inactive") },
            ]}
          />
        </div>

        {isPending ? (
          <div className="grid h-48 place-items-center">
            <Spinner label={t("common.loading")} />
          </div>
        ) : isError ? (
          <StateMessage
            icon={AlertCircle}
            title={t("categories.loadFailed")}
            description={errorMessage(error)}
            action={
              <Button variant="secondary" onClick={() => refetch()}>
                {t("common.retry")}
              </Button>
            }
          />
        ) : list.length === 0 ? (
          tab === "active" ? (
            <StateMessage
              icon={FolderTree}
              title={t("categories.empty")}
              description={t("categories.emptyHint")}
              action={canManage && <Button onClick={() => setDialog({ mode: "main" })}>{t("categories.add.button")}</Button>}
            />
          ) : (
            <StateMessage icon={FolderTree} title={t("categories.emptyInactive")} description={t("categories.emptyInactiveHint")} />
          )
        ) : (
          <Table className="min-w-[820px]">
            <thead>
              <tr>
                <Th>{t("categories.columns.category")}</Th>
                <Th>{t("categories.columns.plans")}</Th>
                <Th className="text-end">{t("categories.columns.subCategories")}</Th>
                <Th className="text-end">{t("categories.columns.opens")}</Th>
                {canManage && (
                  <Th className="w-px">
                    <span className="sr-only">{t("common.actions")}</span>
                  </Th>
                )}
              </tr>
            </thead>
            <tbody>
              {list.map((c) => {
                const index = active.findIndex((s) => s.id === c.id);
                return (
                  <tr key={c.id} className="hover:bg-paper/50">
                    <Td>
                      <div className="flex items-center gap-2.5">
                        <span className="text-lg leading-none" aria-hidden>
                          {c.icon || "🏷️"}
                        </span>
                        <div className="min-w-0">
                          <p className="flex items-center gap-2 font-medium">
                            {c.name}
                            {!c.isActive && (
                              <Badge tone="neutral" dot>
                                {t("categories.inactive")}
                              </Badge>
                            )}
                          </p>
                          {c.description && <p className="text-muted max-w-md truncate text-[13px]">{c.description}</p>}
                        </div>
                      </div>
                    </Td>
                    <Td>
                      <PlansCell category={c} planCount={planCount} />
                    </Td>
                    <Td className="text-end tabular-nums">
                      <Link href={`/sub-categories?main=${c.id}`} className="text-brand hover:underline">
                        {format.number(subCount(c))}
                      </Link>
                    </Td>
                    <Td className="text-end whitespace-nowrap tabular-nums">
                      <UsageCell category={c} />
                    </Td>
                    {canManage && (
                      <Td>
                        <div className="flex justify-end gap-0.5">
                          {c.isActive ? (
                            <>
                              <Button
                                variant="ghost"
                                size="icon"
                                onClick={() => setDialog({ mode: "sub", parentId: c.id })}
                                aria-label={t("categories.addChildLabel", { name: c.name })}
                                tooltip={t("categories.addChild")}
                              >
                                <Plus className="size-4" />
                              </Button>
                              <Button variant="ghost" size="icon" onClick={() => setDialog({ mode: "main", category: c })} aria-label={t("categories.editLabel", { name: c.name })}>
                                <Pencil className="size-4" />
                              </Button>
                              <Button variant="ghost" size="icon" disabled={index <= 0 || reorder.isPending} onClick={() => move(c, -1)} aria-label={t("categories.moveUp", { name: c.name })}>
                                <ArrowUp className="size-4" />
                              </Button>
                              <Button variant="ghost" size="icon" disabled={index >= active.length - 1 || reorder.isPending} onClick={() => move(c, 1)} aria-label={t("categories.moveDown", { name: c.name })}>
                                <ArrowDown className="size-4" />
                              </Button>
                              <Button variant="ghost" size="icon" onClick={() => setConfirm(c)} aria-label={t("categories.deactivateLabel", { name: c.name })} className="text-danger hover:bg-danger-soft">
                                <PowerOff className="size-4" />
                              </Button>
                            </>
                          ) : (
                            <>
                              <Button variant="ghost" size="icon" onClick={() => setDialog({ mode: "main", category: c })} aria-label={t("categories.editLabel", { name: c.name })}>
                                <Pencil className="size-4" />
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon"
                                onClick={() => activate(c)}
                                loading={update.isPending && update.variables?.id === c.id}
                                aria-label={t("categories.activateLabel", { name: c.name })}
                              >
                                <RotateCcw className="size-4" />
                              </Button>
                            </>
                          )}
                        </div>
                      </Td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </Panel>

      {canManage && (
        <CategoryDialog
          open={Boolean(dialog)}
          mode={dialog?.mode ?? "main"}
          category={dialog?.category ?? null}
          parentId={dialog?.parentId ?? null}
          data={data}
          onClose={() => setDialog(null)}
        />
      )}

      {confirm && (
        <Dialog
          open
          onClose={() => setConfirm(null)}
          title={t("categories.deactivateDialog.title", { name: confirm.name })}
          description={t("categories.deactivateDialog.body", { count: descendants(confirm.id, items).filter((d) => d.isActive).length })}
          closeLabel={t("common.close")}
        >
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setConfirm(null)} disabled={deactivate.isPending}>
              {t("common.cancel")}
            </Button>
            <Button variant="danger" onClick={runDeactivate} loading={deactivate.isPending}>
              {t("categories.deactivateDialog.submit")}
            </Button>
          </div>
        </Dialog>
      )}
    </>
  );
}
