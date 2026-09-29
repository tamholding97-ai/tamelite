"use client";

import { useMemo, useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { AlertCircle, ChevronDown, ChevronRight, FolderTree } from "lucide-react";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Pagination } from "@/components/ui/pagination";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { Table, Td, Th } from "@/components/ui/table";
import { useErrorMessage } from "@/hooks/use-error-message";
import { useCategoryMembers, useCategoryUsage } from "../hooks/use-category-usage";
import { ShareBar, When } from "./usage-bits";

/** The members who used a category (and everything under it), most opens first. */
function CategoryMembersDialog({ category, period, onClose }) {
  const t = useTranslations("reports.usage");
  const tc = useTranslations("common");
  const format = useFormatter();
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const { data, isPending } = useCategoryMembers(category?.id, { ...period, page, pageSize });
  if (!category) return null;
  return (
    <Dialog open onClose={onClose} title={t("membersOf", { name: category.name })} description={category.path.join(" › ")} closeLabel={tc("close")} wide>
      {isPending ? (
        <div className="grid h-32 place-items-center">
          <Spinner label={tc("loading")} />
        </div>
      ) : data.items.length === 0 ? (
        <p className="text-muted text-sm">{t("noUseCategory")}</p>
      ) : (
        <div className="flex max-h-[60vh] flex-col overflow-y-auto">
          <table className="w-full text-sm">
            <thead className="text-muted text-xs">
              <tr>
                <th className="py-1.5 text-start font-semibold">{t("columns.member")}</th>
                <th className="py-1.5 text-end font-semibold">{t("columns.opens")}</th>
                <th className="py-1.5 ps-6 text-start font-semibold">{t("columns.lastOpened")}</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((row) => (
                <tr key={row.member.id} className="border-line/60 border-t">
                  <td className="py-2">
                    <div className="flex items-center gap-2.5">
                      <Avatar name={row.member.name} />
                      <div className="min-w-0 leading-tight">
                        <p className="truncate font-medium">{row.member.name}</p>
                        <p className="text-muted truncate text-xs" dir="ltr">
                          {row.member.email ?? row.member.phone}
                        </p>
                      </div>
                    </div>
                  </td>
                  <td className="py-2 text-end font-semibold tabular-nums">{format.number(row.opens)}</td>
                  <td className="py-2 ps-6 text-[13px]">
                    <When iso={row.lastOpenedAt} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <Pagination page={page} pageSize={pageSize} total={data.total} onPageChange={setPage} onPageSizeChange={setPageSize} />
        </div>
      )}
    </Dialog>
  );
}

/**
 * Tab 2: the whole category tree with how members use it. "Opens" = the category itself;
 * "With sub-categories" = it and everything under it. Click the members number for who they are.
 */
export function CategoryUsageTab({ period }) {
  const t = useTranslations("reports.usage");
  const tc = useTranslations("common");
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  const { data, isPending, isError, error, isFetching, refetch } = useCategoryUsage(period);
  const [collapsed, setCollapsed] = useState(() => new Set());
  const [hideUnused, setHideUnused] = useState(false);
  const [membersOf, setMembersOf] = useState(null);

  const rows = useMemo(() => {
    const items = data?.items ?? [];
    const hidden = new Set();
    return items.filter((c) => {
      if (c.parentId && (collapsed.has(c.parentId) || hidden.has(c.parentId))) {
        hidden.add(c.id);
        return false;
      }
      if (hideUnused && c.totalOpens === 0) {
        hidden.add(c.id);
        return false;
      }
      return true;
    });
  }, [data, collapsed, hideUnused]);
  const hasChildren = (id) => (data?.items ?? []).some((c) => c.parentId === id);
  const toggle = (id) =>
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <>
      <div className="border-line flex flex-wrap items-center gap-x-6 gap-y-2 border-b px-5 py-3 text-sm">
        {data && (
          <>
            <span>
              <span className="text-muted">{t("totalOpens")}</span> <span className="font-semibold tabular-nums">{format.number(data.totals.opens)}</span>
            </span>
            <span>
              <span className="text-muted">{t("totalMembers")}</span> <span className="font-semibold tabular-nums">{format.number(data.totals.members)}</span>
            </span>
          </>
        )}
        <label className="ms-auto flex items-center gap-2">
          <input type="checkbox" className="size-4 accent-[var(--color-brand)]" checked={hideUnused} onChange={(e) => setHideUnused(e.target.checked)} />
          {t("hideUnused")}
        </label>
        {isFetching && !isPending && <Spinner />}
      </div>
      {isPending ? (
        <div className="grid h-48 place-items-center">
          <Spinner label={tc("loading")} />
        </div>
      ) : isError ? (
        <StateMessage
          icon={AlertCircle}
          title={t("loadFailed")}
          description={errorMessage(error)}
          action={
            <Button variant="secondary" onClick={() => refetch()}>
              {tc("retry")}
            </Button>
          }
        />
      ) : rows.length === 0 ? (
        <StateMessage icon={FolderTree} title={t("noCategories")} description={t("noCategoriesHint")} />
      ) : (
        <Table className="min-w-[980px]">
          <thead>
            <tr>
              <Th>{t("columns.category")}</Th>
              <Th className="text-end">{t("columns.opens")}</Th>
              <Th className="text-end">{t("columns.withSub")}</Th>
              <Th className="text-end">{t("columns.members")}</Th>
              <Th className="ps-6">{t("columns.share")}</Th>
              <Th>{t("columns.lastOpened")}</Th>
            </tr>
          </thead>
          <tbody>
            {rows.map((c) => (
              <tr key={c.id} className={c.depth === 0 ? "bg-paper/50" : "hover:bg-paper/40"}>
                <Td>
                  <div className="flex items-center gap-2" style={{ paddingInlineStart: `${c.depth * 1.5}rem` }}>
                    {hasChildren(c.id) ? (
                      <button
                        type="button"
                        onClick={() => toggle(c.id)}
                        aria-expanded={!collapsed.has(c.id)}
                        aria-label={t(collapsed.has(c.id) ? "expand" : "collapse", { name: c.name })}
                        className="text-muted hover:bg-surface grid size-6 shrink-0 cursor-pointer place-items-center rounded"
                      >
                        {collapsed.has(c.id) ? <ChevronRight className="size-4 rtl:rotate-180" /> : <ChevronDown className="size-4" />}
                      </button>
                    ) : (
                      <span className="size-6 shrink-0" aria-hidden />
                    )}
                    <span className="text-base leading-none" aria-hidden>
                      {c.icon || "🏷️"}
                    </span>
                    <span className={c.depth === 0 ? "font-semibold" : "font-medium"}>{c.name}</span>
                    {!c.isShown && (
                      <Badge tone="neutral" className="ms-1">
                        {t("inactive")}
                      </Badge>
                    )}
                  </div>
                </Td>
                <Td className="text-end tabular-nums">{format.number(c.opens)}</Td>
                <Td className="text-end font-semibold tabular-nums">{format.number(c.totalOpens)}</Td>
                <Td className="text-end tabular-nums">
                  {c.totalMembers > 0 ? (
                    <button
                      type="button"
                      onClick={() => setMembersOf(c)}
                      className="text-brand cursor-pointer font-semibold hover:underline"
                      aria-label={t("membersOf", { name: c.name })}
                    >
                      {format.number(c.totalMembers)}
                    </button>
                  ) : (
                    <span className="text-muted">0</span>
                  )}
                </Td>
                <Td className="ps-6">
                  <ShareBar value={c.share} />
                </Td>
                <Td className="text-[13px]">
                  <When iso={c.lastOpenedAt} />
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
      <CategoryMembersDialog category={membersOf} period={period} onClose={() => setMembersOf(null)} />
    </>
  );
}
