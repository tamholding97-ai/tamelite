"use client";

import { useMemo, useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { AlertCircle, ArrowDown, ArrowUp, Building2, FolderTree, MousePointerClick, Pencil, Percent, Plus, PowerOff, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Panel } from "@/components/ui/panel";
import { DragHandle, useRowDrag } from "@/components/ui/row-drag";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { Table, Td, Th } from "@/components/ui/table";
import { useErrorMessage } from "@/hooks/use-error-message";
import { Link } from "@/i18n/navigation";
import { useAuth } from "@/features/auth/auth-provider";
import { useCategories, useReorderCategories, useUpdateCategory } from "../hooks/use-categories";
import { CategoryDialog } from "./category-dialog";
import { CategoryTile, PlansCell, UsageCell } from "./category-cells";
import { DeactivateCategoryDialog } from "./deactivate-category-dialog";

function Stat({ icon: Icon, label, value, href }) {
  const body = (
    <>
      <span className="bg-brand-soft/60 text-brand grid size-9 shrink-0 place-items-center rounded-lg">
        <Icon className="size-4" aria-hidden />
      </span>
      <span className="min-w-0">
        <span className="text-ink block text-lg leading-tight font-semibold tabular-nums">{value}</span>
        <span className="text-muted block text-xs">{label}</span>
      </span>
    </>
  );
  const box = "border-line bg-surface flex items-center gap-3 rounded-xl border px-4 py-3";
  return href ? (
    <Link href={href} className={`${box} hover:border-brand/40 hover:bg-brand-soft/15 transition-colors`}>
      {body}
    </Link>
  ) : (
    <div className={box}>{body}</div>
  );
}

/**
 * One category: its details (picture, icon, plans, usage, partners and offers in it) and - for a
 * main category - its sub-categories, to add, edit, reorder (drag or arrows) and make inactive.
 */
export function CategoryDetailView({ id }) {
  const t = useTranslations();
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  const { can } = useAuth();
  const canManage = can("categories.manage");
  const { data, isPending, isError, error, refetch } = useCategories();
  const update = useUpdateCategory();
  const [ask, askDialog] = useConfirm();
  const reorder = useReorderCategories();
  const [dialog, setDialog] = useState(null); // { mode, category } | { mode: "sub", parentId }
  const [confirm, setConfirm] = useState(null);

  const items = useMemo(() => data?.items ?? [], [data]);
  const category = items.find((c) => c.id === id);
  const parent = category?.parentId ? items.find((c) => c.id === category.parentId) : null;
  const subs = items.filter((c) => c.parentId === id);
  const activeSubs = subs.filter((c) => c.isActive);
  const inactiveSubs = subs.filter((c) => !c.isActive);
  const planCount = data?.plans.length ?? 0;
  const offerTotal = (category?.offerCount ?? 0) + subs.reduce((n, s) => n + (s.isActive ? s.offerCount : 0), 0);

  const saveOrder = (activeIds) =>
    reorder.mutate({ parentId: id, ids: [...activeIds, ...inactiveSubs.map((c) => c.id)] }, { onError: (err) => toast.error(errorMessage(err)) });
  const canDrag = canManage && Boolean(category?.isActive);
  const drag = useRowDrag(
    activeSubs.map((c) => c.id),
    saveOrder,
    { disabled: !canDrag || reorder.isPending },
  );
  const move = (c, step) => {
    const ids = activeSubs.map((s) => s.id);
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

  const crumbs = [
    { label: t("categories.title"), href: "/categories" },
    ...(parent ? [{ label: parent.name, href: `/categories/${parent.id}` }] : []),
    { label: category?.name ?? "…" },
  ];

  if (isPending) {
    return (
      <div className="grid h-64 place-items-center">
        <Spinner label={t("common.loading")} />
      </div>
    );
  }
  if (isError || !category) {
    return (
      <>
        <Breadcrumbs items={crumbs} label={t("common.breadcrumb")} />
        <StateMessage
          icon={AlertCircle}
          title={isError ? t("categories.loadFailed") : t("categories.detail.notFound")}
          description={isError ? errorMessage(error) : undefined}
          action={
            isError ? (
              <Button variant="secondary" onClick={() => refetch()}>
                {t("common.retry")}
              </Button>
            ) : (
              <Link href="/categories" className="text-brand text-sm font-semibold hover:underline">
                {t("categories.detail.back")}
              </Link>
            )
          }
        />
      </>
    );
  }

  const isMain = category.depth === 0;
  return (
    <>
      <Breadcrumbs items={crumbs} label={t("common.breadcrumb")} />

      {/* The category */}
      <Panel className="mb-5 overflow-hidden">
        {category.cover && (
          <div className="relative h-36 w-full sm:h-44">
            {/* eslint-disable-next-line @next/next/no-img-element -- uploaded pictures come from the API's media address */}
            <img src={category.cover.urls.large ?? category.cover.urls.medium} alt="" className="absolute inset-0 size-full object-cover" />
            <div className="absolute inset-0 bg-gradient-to-t from-black/40 to-transparent" />
          </div>
        )}
        <div className="flex flex-wrap items-start gap-4 p-5">
          <CategoryTile category={category} className="size-14 rounded-xl" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-ink text-xl font-semibold">{category.name}</h1>
              <Badge tone={category.isActive ? "success" : "neutral"} dot>
                {category.isActive ? t("categories.active") : t("categories.inactive")}
              </Badge>
              <Badge tone="brand">{isMain ? t("categories.detail.main") : t("categories.detail.sub")}</Badge>
            </div>
            <p className="text-muted mt-0.5 text-sm" dir="rtl" lang="ar">
              {category.nameAr}
            </p>
            {category.description && <p className="text-ink/80 mt-2 max-w-2xl text-sm">{category.description}</p>}
            <div className="mt-3 flex flex-wrap items-center gap-2 text-[13px]">
              <span className="text-muted">{t("categories.columns.plans")}:</span>
              <PlansCell category={category} planCount={planCount} />
            </div>
          </div>
          {canManage && (
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" onClick={() => setDialog({ mode: isMain ? "main" : "sub", category })}>
                <Pencil className="size-4" aria-hidden />
                {t("categories.detail.edit")}
              </Button>
              {category.isActive ? (
                <Button variant="secondary" className="text-danger hover:bg-danger-soft" onClick={() => setConfirm(category)}>
                  <PowerOff className="size-4" aria-hidden />
                  {t("categories.detail.deactivate")}
                </Button>
              ) : (
                <Button variant="secondary" onClick={() => activate(category)} loading={update.isPending && update.variables?.id === category.id}>
                  <RotateCcw className="size-4" aria-hidden />
                  {t("categories.detail.activate")}
                </Button>
              )}
            </div>
          )}
        </div>
        <div className="border-line grid gap-3 border-t p-5 sm:grid-cols-2 lg:grid-cols-4">
          {isMain && <Stat icon={FolderTree} label={t("categories.detail.subCount")} value={format.number(activeSubs.length)} />}
          <Stat icon={Building2} label={t("categories.detail.partners")} value={format.number(category.activePartners)} href={`/partners?category=${category.id}`} />
          <Stat icon={Percent} label={t("categories.detail.offers")} value={format.number(offerTotal)} href={`/offers?category=${category.id}`} />
          <Stat icon={MousePointerClick} label={t("categories.detail.opens")} value={format.number(category.usage30d.opens)} />
        </div>
      </Panel>

      {/* Its sub-categories */}
      {isMain && (
        <Panel>
          <div className="border-line flex flex-wrap items-center justify-between gap-3 border-b px-5 py-3">
            <div>
              <h2 className="text-ink font-semibold">{t("categories.detail.subTitle")}</h2>
              <p className="text-muted text-[13px]">{t("categories.detail.subHint")}</p>
            </div>
            {canManage && category.isActive && (
              <Button onClick={() => setDialog({ mode: "sub", parentId: category.id })}>
                <Plus className="size-4" aria-hidden />
                {t("categories.addSub.button")}
              </Button>
            )}
          </div>
          {subs.length === 0 ? (
            <StateMessage icon={FolderTree} title={t("categories.detail.noSubs")} description={t("categories.detail.noSubsHint")} />
          ) : (
            <Table className="min-w-[760px]">
              <thead>
                <tr>
                  {canDrag && (
                    <Th className="w-px">
                      <span className="sr-only">{t("common.dragToReorder")}</span>
                    </Th>
                  )}
                  <Th>{t("categories.sub.columns.name")}</Th>
                  <Th>{t("categories.columns.plans")}</Th>
                  <Th className="text-end">{t("categories.detail.offersColumn")}</Th>
                  <Th className="text-end">{t("categories.columns.opens")}</Th>
                  {canManage && (
                    <Th className="w-px">
                      <span className="sr-only">{t("common.actions")}</span>
                    </Th>
                  )}
                </tr>
              </thead>
              <tbody>
                {[...activeSubs, ...inactiveSubs].map((c) => {
                  const index = activeSubs.findIndex((s) => s.id === c.id);
                  const { className: dragClass, ...dragRow } = canDrag && c.isActive ? drag.rowProps(c.id) : { className: "" };
                  return (
                    <tr key={c.id} {...dragRow} className={`hover:bg-paper/50 ${c.isActive ? "" : "opacity-70"} ${dragClass}`}>
                      {canDrag && <Td className="pe-0">{c.isActive && <DragHandle {...drag.handleProps(c.id)} label={t("categories.dragLabel", { name: c.name })} disabled={reorder.isPending} />}</Td>}
                      <Td>
                        <div className="flex items-center gap-2.5">
                          <CategoryTile category={c} className="size-9" />
                          <div className="min-w-0">
                            <p className="flex items-center gap-2 font-medium">
                              {c.name}
                              {!c.isActive && (
                                <Badge tone="neutral" dot>
                                  {t("categories.inactive")}
                                </Badge>
                              )}
                            </p>
                            {c.description && <p className="text-muted max-w-sm truncate text-[13px]">{c.description}</p>}
                          </div>
                        </div>
                      </Td>
                      <Td>
                        <PlansCell category={c} planCount={planCount} />
                      </Td>
                      <Td className="text-end tabular-nums">{format.number(c.offerCount)}</Td>
                      <Td className="text-end whitespace-nowrap tabular-nums">
                        <UsageCell category={c} />
                      </Td>
                      {canManage && (
                        <Td>
                          <div className="flex justify-end gap-0.5">
                            <Button variant="ghost" size="icon" onClick={() => setDialog({ mode: "sub", category: c })} aria-label={t("categories.editLabel", { name: c.name })}>
                              <Pencil className="size-4" />
                            </Button>
                            {c.isActive ? (
                              <>
                                <Button variant="ghost" size="icon" disabled={index <= 0 || reorder.isPending} onClick={() => move(c, -1)} aria-label={t("categories.moveUp", { name: c.name })}>
                                  <ArrowUp className="size-4" />
                                </Button>
                                <Button variant="ghost" size="icon" disabled={index >= activeSubs.length - 1 || reorder.isPending} onClick={() => move(c, 1)} aria-label={t("categories.moveDown", { name: c.name })}>
                                  <ArrowDown className="size-4" />
                                </Button>
                                <Button variant="ghost" size="icon" onClick={() => setConfirm(c)} aria-label={t("categories.deactivateLabel", { name: c.name })} className="text-danger hover:bg-danger-soft">
                                  <PowerOff className="size-4" />
                                </Button>
                              </>
                            ) : (
                              <Button variant="ghost" size="icon" onClick={() => activate(c)} loading={update.isPending && update.variables?.id === c.id} aria-label={t("categories.activateLabel", { name: c.name })}>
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
            </Table>
          )}
        </Panel>
      )}

      {canManage && (
        <CategoryDialog
          open={Boolean(dialog)}
          mode={dialog?.mode ?? "sub"}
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
