"use client";

import { useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";
import { AlertCircle, ArrowDown, ArrowUp, ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown, FolderTree, Pencil, Plus, PowerOff, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Select } from "@/components/ui/input";
import { Panel } from "@/components/ui/panel";
import { DragHandle, useRowDrag } from "@/components/ui/row-drag";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { StatusTabs } from "@/components/ui/status-tabs";
import { Table, Td, Th } from "@/components/ui/table";
import { useErrorMessage } from "@/hooks/use-error-message";
import { Link } from "@/i18n/navigation";
import { useAuth } from "@/features/auth/auth-provider";
import { useCategories, useReorderCategories, useUpdateCategory } from "../hooks/use-categories";
import { CategoryDialog } from "./category-dialog";
import { CategoryTile, descendants, PlansCell, UsageCell } from "./category-cells";
import { DeactivateCategoryDialog } from "./deactivate-category-dialog";

/** One main category's sub-categories: a header row with the count, then (when open) its rows. */
function Group({ main, rows, tab, open, onToggle, canManage, planCount, items, reorder, onEdit, onAdd, onDeactivate, onActivate, activating }) {
  const t = useTranslations();
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  const shown = items.filter((s) => s.parentId === main.id && s.isShown);
  const all = items.filter((s) => s.parentId === main.id);
  // New order of the shown sub-categories; the others keep their place after them
  const saveOrder = (shownIds) =>
    reorder.mutate(
      { parentId: main.id, ids: [...shownIds, ...all.filter((s) => !shownIds.includes(s.id)).map((s) => s.id)] },
      { onError: (err) => toast.error(errorMessage(err)) },
    );
  const canDrag = canManage && tab === "active";
  const drag = useRowDrag(
    shown.map((s) => s.id),
    saveOrder,
    { disabled: !canDrag || reorder.isPending },
  );
  const move = (c, step) => {
    const ids = shown.map((s) => s.id);
    const i = ids.indexOf(c.id);
    if (!ids[i + step]) return;
    [ids[i], ids[i + step]] = [ids[i + step], ids[i]];
    saveOrder(ids);
  };
  const columns = (canManage ? 4 : 3) + (canDrag ? 1 : 0);

  return (
    <tbody className="border-line border-t-2">
      <tr className="bg-brand-soft/25 hover:bg-brand-soft/40 cursor-pointer" onClick={(e) => !e.target.closest("button, a") && onToggle()}>
        <td colSpan={columns} className="px-4 py-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onToggle}
              aria-expanded={open}
              aria-label={t(open ? "categories.collapse" : "categories.expand", { name: main.name })}
              className="text-muted hover:bg-surface grid size-6 cursor-pointer place-items-center rounded"
            >
              {open ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4 rtl:rotate-180" />}
            </button>
            <CategoryTile category={main} className="size-8" />
            <Link href={`/categories/${main.id}`} className="hover:text-brand font-bold hover:underline">
              {main.name}
            </Link>
            <span
              className="bg-brand inline-grid text-white min-w-6 place-items-center rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums"
              title={t("categories.sub.count", { count: rows.length })}
            >
              {format.number(rows.length)}
            </span>
            <span className="text-muted text-[13px]">{t("categories.sub.countLabel", { count: rows.length })}</span>
            <span className="ms-2">
              <PlansCell category={main} planCount={planCount} />
            </span>
            {canManage && tab === "active" && (
              <Button variant="ghost" size="sm" className="ms-auto" onClick={onAdd}>
                <Plus className="size-3.5" aria-hidden />
                {t("categories.addSub.inMain", { name: main.name })}
              </Button>
            )}
          </div>
        </td>
      </tr>
      {open && rows.length === 0 && (
        <tr>
          <td colSpan={columns} className="text-muted px-4 py-3 ps-14 text-[13px]">
            {t("categories.sub.emptyGroup")}
          </td>
        </tr>
      )}
      {open &&
        rows.map((c) => {
          const index = shown.findIndex((s) => s.id === c.id);
          const { className: dragClass, ...dragRow } = canDrag ? drag.rowProps(c.id) : { className: "" };
          return (
            <tr key={c.id} {...dragRow} className={`hover:bg-paper/50 ${dragClass}`}>
              {canDrag && (
                <Td className="pe-0 ps-8">
                  <DragHandle {...drag.handleProps(c.id)} label={t("categories.dragLabel", { name: c.name })} disabled={reorder.isPending} />
                </Td>
              )}
              <Td>
                <div className={`flex items-center gap-2 ${canDrag ? "" : "ps-8"}`}>
                  <CategoryTile category={c} className="size-8" />
                  <div className="min-w-0">
                    <p className="font-medium">{c.name}</p>
                    {c.description && <p className="text-muted max-w-sm truncate text-[13px]">{c.description}</p>}
                  </div>
                </div>
              </Td>
              <Td>
                <PlansCell category={c} planCount={planCount} />
              </Td>
              <Td className="text-end whitespace-nowrap tabular-nums">
                <UsageCell category={c} />
              </Td>
              {canManage && (
                <Td>
                  <div className="flex justify-end gap-0.5">
                    <Button variant="ghost" size="icon" onClick={() => onEdit(c)} aria-label={t("categories.editLabel", { name: c.name })}>
                      <Pencil className="size-4" />
                    </Button>
                    {tab === "active" ? (
                      <>
                        <Button variant="ghost" size="icon" disabled={index <= 0 || reorder.isPending} onClick={() => move(c, -1)} aria-label={t("categories.moveUp", { name: c.name })}>
                          <ArrowUp className="size-4" />
                        </Button>
                        <Button variant="ghost" size="icon" disabled={index >= shown.length - 1 || reorder.isPending} onClick={() => move(c, 1)} aria-label={t("categories.moveDown", { name: c.name })}>
                          <ArrowDown className="size-4" />
                        </Button>
                        <Button variant="ghost" size="icon" onClick={() => onDeactivate(c)} aria-label={t("categories.deactivateLabel", { name: c.name })} className="text-danger hover:bg-danger-soft">
                          <PowerOff className="size-4" />
                        </Button>
                      </>
                    ) : (
                      <Button variant="ghost" size="icon" onClick={() => onActivate(c)} loading={activating === c.id} aria-label={t("categories.activateLabel", { name: c.name })}>
                        <RotateCcw className="size-4" />
                      </Button>
                    )}
                  </div>
                </Td>
              )}
            </tr>
          );
        })}
    </tbody>
  );
}

/**
 * Sub-categories, grouped by main category (closed until opened). Categories have two levels: main
 * categories and their sub-categories. Drag rows (or use the arrows) to set the order. Nothing is
 * removed: "delete" makes it inactive.
 */
export function SubCategoriesView() {
  const t = useTranslations();
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  const { can } = useAuth();
  const canManage = can("categories.manage");
  const searchParams = useSearchParams();
  const { data, isPending, isError, error, refetch } = useCategories();
  const update = useUpdateCategory();
  const [ask, askDialog] = useConfirm();
  const reorder = useReorderCategories();

  const [tab, setTab] = useState("active");
  const [mainFilter, setMainFilter] = useState(searchParams.get("main") ?? "");
  // Groups start closed; the one asked for in the address starts open
  const [openGroups, setOpenGroups] = useState(() => new Set(searchParams.get("main") ? [searchParams.get("main")] : []));
  const [dialog, setDialog] = useState(null); // { category } | { parentId }
  const [confirm, setConfirm] = useState(null);

  const items = useMemo(() => data?.items ?? [], [data]);
  const planCount = data?.plans.length ?? 0;
  const mains = items.filter((c) => c.depth === 0 && c.isActive);
  const shownMains = mains.filter((m) => !mainFilter || m.id === mainFilter);
  const groups = shownMains
    .map((main) => ({ main, rows: descendants(main.id, items).filter((c) => (tab === "active" ? c.isShown : !c.isActive)) }))
    .filter((g) => tab === "active" || g.rows.length > 0);
  const total = (kind) => mains.reduce((n, main) => n + descendants(main.id, items).filter((c) => (kind === "active" ? c.isShown : !c.isActive)).length, 0);
  const allOpen = groups.length > 0 && groups.every((g) => openGroups.has(g.main.id));

  const toggle = (id) =>
    setOpenGroups((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const activate = async (c) => {
    if (await ask({ title: t("confirm.categoryActivate.title", { name: c.name }), description: t("confirm.categoryActivate.description"), confirmLabel: t("confirm.activate") })) activateNow(c);
  };
  const activateNow = (c) =>
    update.mutate(
      { id: c.id, isActive: true },
      { onSuccess: () => toast.success(t("categories.activated", { name: c.name })), onError: (err) => toast.error(errorMessage(err)) },
    );
  const canDrag = canManage && tab === "active";

  return (
    <>
      <PageHeader
        title={t("categories.sub.title")}
        description={t("categories.sub.description")}
        actions={
          <div className="flex flex-wrap items-center gap-3">
            <Link href="/categories" className="text-brand text-sm font-medium hover:underline">
              {t("categories.sub.goToMain")}
            </Link>
            {canManage && (
              <Button onClick={() => setDialog({ parentId: mainFilter || null })} disabled={mains.length === 0}>
                <Plus className="size-4" aria-hidden />
                {t("categories.addSub.button")}
              </Button>
            )}
          </div>
        }
      />

      <Panel>
        <div className="border-line flex flex-wrap items-center justify-between gap-3 border-b px-5 py-3">
          <StatusTabs
            label={t("categories.columns.status")}
            value={tab}
            onChange={setTab}
            options={["active", "inactive"].map((value) => ({
              value,
              label: data ? `${t(`categories.${value}`)} (${format.number(total(value))})` : t(`categories.${value}`),
            }))}
          />
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="ghost" size="sm" onClick={() => setOpenGroups(allOpen ? new Set() : new Set(groups.map((g) => g.main.id)))} disabled={groups.length === 0}>
              {allOpen ? <ChevronsDownUp className="size-4" aria-hidden /> : <ChevronsUpDown className="size-4" aria-hidden />}
              {t(allOpen ? "categories.sub.closeAll" : "categories.sub.openAll")}
            </Button>
            <Select value={mainFilter} onChange={(e) => setMainFilter(e.target.value)} aria-label={t("categories.sub.filterMain")} className="w-auto min-w-52">
              <option value="">{t("categories.sub.allMain")}</option>
              {mains.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </Select>
          </div>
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
        ) : mains.length === 0 ? (
          <StateMessage
            icon={FolderTree}
            title={t("categories.sub.noMain")}
            description={t("categories.sub.noMainHint")}
            action={
              <Link href="/categories" className="text-brand text-sm font-semibold hover:underline">
                {t("categories.sub.goToMain")}
              </Link>
            }
          />
        ) : groups.length === 0 ? (
          <StateMessage icon={FolderTree} title={t("categories.sub.emptyInactive")} description={t("categories.emptyInactiveHint")} />
        ) : (
          <Table className="min-w-[900px]">
            <thead>
              <tr>
                {canDrag && (
                  <Th className="w-px">
                    <span className="sr-only">{t("common.dragToReorder")}</span>
                  </Th>
                )}
                <Th>{t("categories.sub.columns.name")}</Th>
                <Th>{t("categories.columns.plans")}</Th>
                <Th className="text-end">{t("categories.columns.opens")}</Th>
                {canManage && (
                  <Th className="w-px">
                    <span className="sr-only">{t("common.actions")}</span>
                  </Th>
                )}
              </tr>
            </thead>
            {groups.map(({ main, rows }) => (
              <Group
                key={main.id}
                main={main}
                rows={rows}
                tab={tab}
                open={openGroups.has(main.id)}
                onToggle={() => toggle(main.id)}
                canManage={canManage}
                planCount={planCount}
                items={items}
                reorder={reorder}
                onEdit={(category) => setDialog({ category })}
                onAdd={() => setDialog({ parentId: main.id })}
                onDeactivate={setConfirm}
                onActivate={activate}
                activating={update.isPending ? update.variables?.id : null}
              />
            ))}
          </Table>
        )}
      </Panel>

      {canManage && (
        <CategoryDialog
          open={Boolean(dialog)}
          mode="sub"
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
