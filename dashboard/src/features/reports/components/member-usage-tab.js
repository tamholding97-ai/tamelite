"use client";

import { Fragment, useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { AlertCircle, ChevronDown, ChevronRight, Search, Users } from "lucide-react";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Pagination, usePagination } from "@/components/ui/pagination";
import { SortableTh } from "@/components/ui/sortable-th";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { Table, Td, Th } from "@/components/ui/table";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useErrorMessage } from "@/hooks/use-error-message";
import { useMemberUsage, useMemberUsageDetail } from "../hooks/use-category-usage";
import { PathText, ShareBar, When } from "./usage-bits";

/** Everything one member opened in the period, most first (shown under their row). */
function MemberDetail({ memberId, period, colSpan }) {
  const t = useTranslations("reports.usage");
  const format = useFormatter();
  const { data, isPending } = useMemberUsageDetail(memberId, period);
  return (
    <tr className="bg-paper/40">
      <td colSpan={colSpan} className="px-6 py-3">
        {isPending ? (
          <Spinner />
        ) : data.categories.length === 0 ? (
          <p className="text-muted text-sm">{t("noUse")}</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="text-muted text-xs">
              <tr>
                <th className="py-1 text-start font-semibold">{t("columns.category")}</th>
                <th className="py-1 text-end font-semibold">{t("columns.opens")}</th>
                <th className="py-1 ps-6 text-start font-semibold">{t("columns.share")}</th>
                <th className="py-1 text-start font-semibold">{t("columns.lastOpened")}</th>
              </tr>
            </thead>
            <tbody>
              {data.categories.map((c) => (
                <tr key={c.categoryId} className="border-line/60 border-t">
                  <td className="py-1.5">
                    <span className="me-1.5" aria-hidden>
                      {c.icon || "🏷️"}
                    </span>
                    <PathText path={c.path} />
                    {!c.isShown && (
                      <Badge tone="neutral" className="ms-2">
                        {t("inactive")}
                      </Badge>
                    )}
                  </td>
                  <td className="py-1.5 text-end tabular-nums">{format.number(c.opens)}</td>
                  <td className="py-1.5 ps-6">
                    <ShareBar value={c.share} />
                  </td>
                  <td className="py-1.5 text-[13px]">
                    <When iso={c.lastOpenedAt} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </td>
    </tr>
  );
}

/** Tab 1: members and how they use the categories. Click a member for their full breakdown. */
export function MemberUsageTab({ period }) {
  const t = useTranslations("reports.usage");
  const tc = useTranslations("common");
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState({ by: "opens", dir: "desc" });
  const [open, setOpen] = useState(null);
  const { page, setPage, pageSize, setPageSize, resetPage } = usePagination("category-usage-members", 20);
  const debounced = useDebouncedValue(search);
  const { data, isPending, isError, error, isFetching, refetch } = useMemberUsage({
    ...period,
    search: debounced || undefined,
    page,
    pageSize,
    sortBy: sort.by,
    sortDir: sort.dir,
  });
  const onSort = (column) => {
    setSort((current) => ({ by: column, dir: current.by === column && current.dir === "desc" ? "asc" : "desc" }));
    resetPage();
  };
  const sortProps = { sort, onSort };
  const columns = 6;

  return (
    <>
      <div className="border-line flex flex-wrap items-center gap-3 border-b px-5 py-3">
        <div className="relative min-w-56 flex-1">
          <Search className="text-muted pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2" aria-hidden />
          <Input
            type="search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              resetPage();
            }}
            placeholder={t("searchMembers")}
            aria-label={t("searchMembers")}
            className="ps-9"
          />
        </div>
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
      ) : data.items.length === 0 ? (
        <StateMessage icon={Users} title={t(debounced ? "noMatch" : "noMembers")} description={debounced ? undefined : t("noMembersHint")} />
      ) : (
        <>
          <Table className="min-w-[980px]">
            <thead>
              <tr>
                <SortableTh column="name" {...sortProps}>
                  {t("columns.member")}
                </SortableTh>
                <SortableTh column="opens" {...sortProps} className="text-end">
                  {t("columns.opens")}
                </SortableTh>
                <SortableTh column="categories" {...sortProps} className="text-end">
                  {t("columns.categoriesUsed")}
                </SortableTh>
                <Th>{t("columns.topCategories")}</Th>
                <SortableTh column="lastOpened" {...sortProps}>
                  {t("columns.lastOpened")}
                </SortableTh>
                <Th className="w-px">
                  <span className="sr-only">{tc("actions")}</span>
                </Th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((row) => {
                const isOpen = open === row.member.id;
                return (
                  <Fragment key={row.member.id}>
                    <tr className="hover:bg-paper/50 cursor-pointer" onClick={() => setOpen(isOpen ? null : row.member.id)}>
                      <Td>
                        <div className="flex items-center gap-3">
                          <Avatar name={row.member.name} />
                          <div className="min-w-0 leading-tight">
                            <p className="truncate font-medium">{row.member.name}</p>
                            <p className="text-muted truncate text-[13px]" dir="ltr">
                              {row.member.email ?? row.member.phone}
                            </p>
                            {row.member.cardTypeName && <p className="text-muted text-xs">{row.member.cardTypeName}</p>}
                          </div>
                        </div>
                      </Td>
                      <Td className="text-end font-semibold tabular-nums">{format.number(row.opens)}</Td>
                      <Td className="text-end tabular-nums">{format.number(row.categories)}</Td>
                      <Td>
                        <div className="flex max-w-md flex-wrap gap-1">
                          {row.top.map((c) => (
                            <span key={c.categoryId} className="border-line bg-surface rounded-full border px-2 py-0.5 text-xs" title={c.path.join(" › ")}>
                              {c.icon ? `${c.icon} ` : ""}
                              {c.name} <span className="text-muted">×{format.number(c.opens)}</span>
                            </span>
                          ))}
                        </div>
                      </Td>
                      <Td className="text-[13px]">
                        <When iso={row.lastOpenedAt} />
                      </Td>
                      <Td>
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-expanded={isOpen}
                          aria-label={t(isOpen ? "hideBreakdown" : "showBreakdown", { name: row.member.name })}
                          onClick={(e) => {
                            e.stopPropagation();
                            setOpen(isOpen ? null : row.member.id);
                          }}
                        >
                          {isOpen ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4 rtl:rotate-180" />}
                        </Button>
                      </Td>
                    </tr>
                    {isOpen && <MemberDetail memberId={row.member.id} period={period} colSpan={columns} />}
                  </Fragment>
                );
              })}
            </tbody>
          </Table>
          <Pagination page={page} pageSize={pageSize} total={data.total} onPageChange={setPage} onPageSizeChange={setPageSize} />
        </>
      )}
    </>
  );
}
