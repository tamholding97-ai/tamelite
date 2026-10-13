"use client";

import { useMemo, useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { AlertCircle, ArrowDown, ArrowUp, ChevronRight, FolderTree, Pencil, Plus, PowerOff, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Panel } from "@/components/ui/panel";
import { DragHandle, useRowDrag } from "@/components/ui/row-drag";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { StatusTabs } from "@/components/ui/status-tabs";
import { Table, Td, Th } from "@/components/ui/table";
import { useErrorMessage } from "@/hooks/use-error-message";
import { useScreenLabel } from "@/hooks/use-screen-label";
import { Link, useRouter } from "@/i18n/navigation";
import { useAuth } from "@/features/auth/auth-provider";
import { useCategories, useReorderCategories, useTopScreens, useUpdateCategory } from "../hooks/use-categories";
import { CategoryDialog } from "./category-dialog";
import { CategoryTile, descendants, PlansCell, UsageCell } from "./category-cells";
import { DeactivateCategoryDialog } from "./deactivate-category-dialog";

/** A click on the row opens the category, except on its buttons and links. */
const isControl = (e) => Boolean(e.target.closest("button, a, [role=img]"));

/**
 * Categories: the main categories. Click one to open it (its sub-categories, details and actions).
 * Drag rows (or use the arrows) to set the order. "Delete" makes a category inactive; nothing is removed.
 */
export function CategoriesView() {
  const screenLabel = useScreenLabel();
  const t = useTranslations();
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  const router = useRouter();
  const { can } = useAuth();
  const canManage = can("categories.manage");
  const { data, isPending, isError, error, refetch } = useCategories();
  const { data: screens } = useTopScreens();
  const update = useUpdateCategory();
  const [ask, askDialog] = useConfirm();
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

  // New order of the active main categories (inactive ones keep their place after them)
  const saveOrder = (activeIds) =>
    reorder.mutate(
      { parentId: null, ids: [...activeIds, ...inactive.map((c) => c.id)] },
      { onError: (err) => toast.error(errorMessage(err)) },
    );
  const drag = useRowDrag(
    active.map((c) => c.id),
    saveOrder,
    { disabled: !canManage || tab !== "active" || reorder.isPending },
  );
  const move = (c, step) => {
    const ids = active.map((s) => s.id);
    const i = ids.indexOf(c.id);
    if (!ids[i + step]) return;
    [ids[i], ids[i + step]] = [ids[i + step], ids[i]];
    saveOrder(ids);
  };
  const activate = async (c) => {
    if (await ask({ title: t("confirm.categoryActivate.title", { name: c.name }), description: t("confirm.categoryActivate.description"), confirmLabel: t("confirm.activate") })) activateNow(c);
  };
  const activateNow = (c) =>
    update.mutate(
      { id: c.id, isActive: true },
      { onSuccess: () => toast.success(t("categories.activated", { name: c.name })), onError: (err) => toast.error(errorMessage(err)) },
    );

  const list = tab === "active" ? active : inactive;
  const canDrag = canManage && tab === "active";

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
            <span key={s.screen} className="border-line bg-surface rounded-full border px-2.5 py-0.5" title={s.screen}>
              {screenLabel(s.screen)} <span className="text-muted">×{format.number(s.opens)}</span>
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
          <Table className="min-w-[860px]">
            <thead>
              <tr>
                {canDrag && (
                  <Th className="w-px">
                    <span className="sr-only">{t("common.dragToReorder")}</span>
                  </Th>
                )}
                <Th>{t("categories.columns.category")}</Th>
                <Th>{t("categories.columns.plans")}</Th>
                <Th className="text-end">{t("categories.columns.subCategories")}</Th>
                <Th className="text-end">{t("categories.columns.opens")}</Th>
                <Th className="w-px">
                  <span className="sr-only">{t("common.actions")}</span>
                </Th>
              </tr>
            </thead>
            <tbody>
              {list.map((c) => {
                const index = active.findIndex((s) => s.id === c.id);
                const { className: dragClass, ...dragRow } = canDrag ? drag.rowProps(c.id) : { className: "" };
                return (
                  <tr
                    key={c.id}
                    {...dragRow}
                    onClick={(e) => !isControl(e) && router.push(`/categories/${c.id}`)}
                    className={`hover:bg-brand-soft/25 cursor-pointer transition-colors ${dragClass}`}
                  >
                    {canDrag && (
                      <Td className="pe-0">
                        <DragHandle {...drag.handleProps(c.id)} label={t("categories.dragLabel", { name: c.name })} disabled={reorder.isPending} />
                      </Td>
                    )}
                    <Td>
                      <div className="flex items-center gap-2.5">
                        <CategoryTile category={c} />
                        <div className="min-w-0">
                          <p className="flex items-center gap-2 font-medium">
                            <Link href={`/categories/${c.id}`} className="hover:text-brand hover:underline">
                              {c.name}
                            </Link>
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
                      <span className="bg-brand-soft/60 text-brand-strong inline-grid min-w-7 place-items-center rounded-full px-2 py-0.5 text-xs font-semibold">
                        {format.number(subCount(c))}
                      </span>
                    </Td>
                    <Td className="text-end whitespace-nowrap tabular-nums">
                      <UsageCell category={c} />
                    </Td>
                    <Td>
                      <div className="flex items-center justify-end gap-0.5">
                        {canManage &&
                          (c.isActive ? (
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
                          ))}
                        <ChevronRight className="text-muted ms-1 size-4 rtl:rotate-180" aria-hidden />
                      </div>
                    </Td>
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
      {askDialog}
      <DeactivateCategoryDialog category={confirm} items={items} onClose={() => setConfirm(null)} />
    </>
  );
}
