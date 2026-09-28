"use client";

import { useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";
import { AlertCircle, ArrowDown, ArrowUp, ChevronDown, ChevronRight, FolderTree, Pencil, Plus, PowerOff, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Select } from "@/components/ui/input";
import { Panel } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { StatusTabs } from "@/components/ui/status-tabs";
import { Table, Td, Th } from "@/components/ui/table";
import { useErrorMessage } from "@/hooks/use-error-message";
import { Link } from "@/i18n/navigation";
import { useAuth } from "@/features/auth/auth-provider";
import { useCategories, useDeactivateCategory, useReorderCategories, useUpdateCategory } from "../hooks/use-categories";
import { CategoryDialog } from "./category-dialog";
import { descendants, PlansCell, UsageCell } from "./category-cells";

/**
 * Sub-categories: everything under the main categories, grouped by main category. A sub-category
 * takes sub-sub-categories only when "has its own sub-categories" is on. Nothing is removed:
 * "delete" makes it inactive, with everything under it.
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
  const deactivate = useDeactivateCategory();
  const reorder = useReorderCategories();

  const [tab, setTab] = useState("active");
  const [mainFilter, setMainFilter] = useState(searchParams.get("main") ?? "");
  const [collapsed, setCollapsed] = useState(() => new Set());
  const [dialog, setDialog] = useState(null); // { category } | { parentId }
  const [confirm, setConfirm] = useState(null);

  const items = useMemo(() => data?.items ?? [], [data]);
  const planCount = data?.plans.length ?? 0;
  const mains = items.filter((c) => c.depth === 0 && c.isActive);
  const shownMains = mains.filter((m) => !mainFilter || m.id === mainFilter);
  // Per main category: its sub-categories for the tab (active tab: shown ones; inactive tab: made inactive)
  const groups = shownMains.map((main) => ({
    main,
    rows: descendants(main.id, items).filter((c) => (tab === "active" ? c.isShown : !c.isActive)),
  }));
  // Tab counts: every sub-category under an active main category
  const total = (kind) =>
    mains.reduce((n, main) => n + descendants(main.id, items).filter((c) => (kind === "active" ? c.isShown : !c.isActive)).length, 0);

  const levelName = (depth) => (depth === 1 ? t("categories.levels.sub") : depth === 2 ? t("categories.levels.subSub") : t("categories.levels.deeper", { level: depth }));
  const siblings = (c) => items.filter((s) => s.parentId === c.parentId && s.isShown);
  const move = (c, step) => {
    const shownIds = siblings(c).map((s) => s.id);
    const target = shownIds[shownIds.indexOf(c.id) + step];
    if (!target) return;
    const ids = items.filter((s) => s.parentId === c.parentId).map((s) => s.id);
    const i = ids.indexOf(c.id);
    const j = ids.indexOf(target);
    [ids[i], ids[j]] = [ids[j], ids[i]];
    reorder.mutate({ parentId: c.parentId, ids }, { onError: (err) => toast.error(errorMessage(err)) });
  };
  const toggleGroup = (id) =>
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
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

  const columns = canManage ? 6 : 5;
  const nothing = groups.every((g) => g.rows.length === 0);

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
          <Select
            value={mainFilter}
            onChange={(e) => setMainFilter(e.target.value)}
            aria-label={t("categories.sub.filterMain")}
            className="w-auto min-w-52"
          >
            <option value="">{t("categories.sub.allMain")}</option>
            {mains.map((m) => (
              <option key={m.id} value={m.id}>
                {`${m.icon ? `${m.icon} ` : ""}${m.name}`}
              </option>
            ))}
          </Select>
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
        ) : tab === "inactive" && nothing ? (
          <StateMessage icon={FolderTree} title={t("categories.sub.emptyInactive")} description={t("categories.emptyInactiveHint")} />
        ) : (
          <Table className="min-w-[980px]">
            <thead>
              <tr>
                <Th>{t("categories.sub.columns.name")}</Th>
                <Th>{t("categories.sub.columns.level")}</Th>
                <Th>{t("categories.sub.columns.hasChildren")}</Th>
                <Th>{t("categories.columns.plans")}</Th>
                <Th className="text-end">{t("categories.columns.opens")}</Th>
                {canManage && (
                  <Th className="w-px">
                    <span className="sr-only">{t("common.actions")}</span>
                  </Th>
                )}
              </tr>
            </thead>
            {groups.map(({ main, rows }) => {
              if (tab === "inactive" && rows.length === 0) return null;
              const isCollapsed = collapsed.has(main.id);
              return (
                <tbody key={main.id} className="border-line border-t-2">
                  {/* Group header: the main category */}
                  <tr className="bg-paper/70">
                    <td colSpan={columns} className="px-4 py-2.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => toggleGroup(main.id)}
                          aria-expanded={!isCollapsed}
                          aria-label={t(isCollapsed ? "categories.expand" : "categories.collapse", { name: main.name })}
                          className="text-muted hover:bg-surface grid size-6 cursor-pointer place-items-center rounded"
                        >
                          {isCollapsed ? <ChevronRight className="size-4 rtl:rotate-180" /> : <ChevronDown className="size-4" />}
                        </button>
                        <span className="text-lg leading-none" aria-hidden>
                          {main.icon || "🏷️"}
                        </span>
                        <span className="font-bold">{main.name}</span>
                        <span className="text-muted text-[13px]">{t("categories.sub.count", { count: rows.length })}</span>
                        <span className="ms-2">
                          <PlansCell category={main} planCount={planCount} />
                        </span>
                        {canManage && tab === "active" && (
                          <Button variant="ghost" size="sm" className="ms-auto" onClick={() => setDialog({ parentId: main.id })}>
                            <Plus className="size-3.5" aria-hidden />
                            {t("categories.addSub.inMain", { name: main.name })}
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                  {!isCollapsed && rows.length === 0 && (
                    <tr>
                      <td colSpan={columns} className="text-muted px-4 py-3 ps-12 text-[13px]">
                        {t("categories.sub.emptyGroup")}
                      </td>
                    </tr>
                  )}
                  {!isCollapsed &&
                    rows.map((c) => {
                      const sibs = siblings(c);
                      const index = sibs.findIndex((s) => s.id === c.id);
                      return (
                        <tr key={c.id} className="hover:bg-paper/40">
                          <Td>
                            <div className="flex items-center gap-2" style={{ paddingInlineStart: `${(c.depth - 1) * 1.5 + 1.5}rem` }}>
                              <span className="text-muted" aria-hidden>
                                {c.depth > 1 ? "└" : ""}
                              </span>
                              <span className="text-base leading-none" aria-hidden>
                                {c.icon || "🏷️"}
                              </span>
                              <div className="min-w-0">
                                <p className="font-medium">{c.name}</p>
                                {tab === "inactive" ? (
                                  <p className="text-muted text-[13px]">{c.path.slice(0, -1).join(" › ")}</p>
                                ) : (
                                  c.description && <p className="text-muted max-w-sm truncate text-[13px]">{c.description}</p>
                                )}
                              </div>
                            </div>
                          </Td>
                          <Td className="whitespace-nowrap text-[13px]">{levelName(c.depth)}</Td>
                          <Td>
                            {c.allowsChildren ? (
                              <Badge tone="success" dot>
                                {t("categories.sub.yesChildren", { count: descendants(c.id, items).filter((d) => d.parentId === c.id && d.isActive).length })}
                              </Badge>
                            ) : (
                              <span className="text-muted text-[13px]">{t("categories.sub.noChildren")}</span>
                            )}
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
                                {tab === "active" ? (
                                  <>
                                    {c.allowsChildren && (
                                      <Button
                                        variant="ghost"
                                        size="icon"
                                        onClick={() => setDialog({ parentId: c.id })}
                                        aria-label={t("categories.addChildLabel", { name: c.name })}
                                        tooltip={t("categories.addSubSub")}
                                      >
                                        <Plus className="size-4" />
                                      </Button>
                                    )}
                                    <Button variant="ghost" size="icon" onClick={() => setDialog({ category: c })} aria-label={t("categories.editLabel", { name: c.name })}>
                                      <Pencil className="size-4" />
                                    </Button>
                                    <Button variant="ghost" size="icon" disabled={index <= 0 || reorder.isPending} onClick={() => move(c, -1)} aria-label={t("categories.moveUp", { name: c.name })}>
                                      <ArrowUp className="size-4" />
                                    </Button>
                                    <Button variant="ghost" size="icon" disabled={index >= sibs.length - 1 || reorder.isPending} onClick={() => move(c, 1)} aria-label={t("categories.moveDown", { name: c.name })}>
                                      <ArrowDown className="size-4" />
                                    </Button>
                                    <Button variant="ghost" size="icon" onClick={() => setConfirm(c)} aria-label={t("categories.deactivateLabel", { name: c.name })} className="text-danger hover:bg-danger-soft">
                                      <PowerOff className="size-4" />
                                    </Button>
                                  </>
                                ) : (
                                  <>
                                    <Button variant="ghost" size="icon" onClick={() => setDialog({ category: c })} aria-label={t("categories.editLabel", { name: c.name })}>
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
              );
            })}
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
