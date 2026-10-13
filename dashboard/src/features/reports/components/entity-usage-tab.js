"use client";

import { useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { AlertCircle, Search, Users } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Pagination, usePagination } from "@/components/ui/pagination";
import { SortableTh } from "@/components/ui/sortable-th";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { Table, Td, Th } from "@/components/ui/table";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useErrorMessage } from "@/hooks/use-error-message";
import { useRouter } from "@/i18n/navigation";
import { reportsService } from "@/services/reports.service";
import { useUsage } from "../hooks/use-reports";
import { CsvButton, downloadCsv } from "./report-bits";
import { When } from "./usage-bits";

// Where a row opens: the partner, the branch (under its partner), the offer
const HREF = {
  partners: (r) => `/partners/${r.id}`,
  branches: (r) => `/partners/${r.partnerId}/branches/${r.id}`,
  offers: (r) => `/offers/${r.id}`,
};

/** Every page of a usage list (up to 5,000 rows), for the CSV. */
async function allRows(kind, query) {
  const rows = [];
  for (let page = 1; page <= 50; page++) {
    const data = await reportsService.usage(kind, { ...query, page, pageSize: 100 });
    rows.push(...data.items);
    if (rows.length >= data.total) break;
  }
  return rows;
}

/**
 * App Usage › Partners, Branches or Offers (`kind`): how often members opened each in the app, how
 * many members, how often it was used, conversion and savings. Searchable, sortable; a row opens it.
 */
export function EntityUsageTab({ kind, period }) {
  const t = useTranslations("reports.usage");
  const format = useFormatter();
  const router = useRouter();
  const errorMessage = useErrorMessage();
  const [search, setSearch] = useState("");
  const debounced = useDebouncedValue(search.trim(), 300);
  const [sort, setSort] = useState({ by: "uses", dir: "desc" });
  const { page, setPage, pageSize, setPageSize, resetPage } = usePagination(`usage-${kind}`);
  const query = { ...period, search: debounced || undefined, sortBy: sort.by, sortDir: sort.dir };
  const { data, isPending, isError, error } = useUsage(kind, { ...query, page, pageSize });
  const onSort = (column) => {
    setSort((s) => ({ by: column, dir: s.by === column && s.dir === "desc" ? "asc" : "desc" }));
    resetPage();
  };
  const sortProps = { sort, onSort };
  const n = (v) => format.number(v);
  const qar = (v) => format.number(v, { style: "currency", currency: "QAR", maximumFractionDigits: 0 });
  const pct = (v) => (v === null || v === undefined ? "—" : format.number(v, { style: "percent", maximumFractionDigits: 1 }));
  const nameLabel = t(`entities.${kind}.name`);

  return (
    <div>
      <div className="border-line flex flex-wrap items-center justify-between gap-3 border-b px-5 py-3">
        <div className="relative w-full max-w-xs">
          <Search className="text-muted pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2" aria-hidden />
          <Input
            type="search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              resetPage();
            }}
            placeholder={t(`entities.${kind}.search`)}
            className="ps-9"
            aria-label={t(`entities.${kind}.search`)}
          />
        </div>
        <CsvButton
          onDownload={async () => {
            const rows = await allRows(kind, query);
            downloadCsv(
              `${kind}-usage-${period.dateFrom}-${period.dateTo}.csv`,
              [nameLabel, t("columns.detail"), t("columns.opens"), t("columns.viewers"), t("columns.uses"), t("columns.users"), t("columns.conversion"), t("columns.saved")],
              rows.map((r) => [r.name, r.extra ?? "", r.opens, r.viewers, r.uses, r.users, r.conversion === null ? "" : Math.round(r.conversion * 1000) / 10 + "%", r.savings]),
            );
          }}
        />
      </div>
      {isPending ? (
        <div className="grid h-40 place-items-center">
          <Spinner />
        </div>
      ) : isError ? (
        <StateMessage icon={AlertCircle} title={t("loadFailed")} description={errorMessage(error)} />
      ) : data.items.length === 0 ? (
        <StateMessage icon={Users} title={debounced ? t("noMatch") : t("noUse")} />
      ) : (
        <>
          <Table className="min-w-[960px]">
            <thead>
              <tr>
                <SortableTh column="name" {...sortProps}>{nameLabel}</SortableTh>
                <SortableTh column="opens" {...sortProps} className="text-end">{t("columns.opens")}</SortableTh>
                <SortableTh column="viewers" {...sortProps} className="text-end">{t("columns.viewers")}</SortableTh>
                <SortableTh column="uses" {...sortProps} className="text-end">{t("columns.uses")}</SortableTh>
                <SortableTh column="conversion" {...sortProps} className="text-end">{t("columns.conversion")}</SortableTh>
                <SortableTh column="savings" {...sortProps} className="text-end">{t("columns.saved")}</SortableTh>
                <SortableTh column="last" {...sortProps}>{t("columns.lastActivity")}</SortableTh>
              </tr>
            </thead>
            <tbody>
              {data.items.map((r) => (
                <tr key={r.id} onClick={() => router.push(HREF[kind](r))} className="hover:bg-paper/50 cursor-pointer">
                  <Td className="max-w-80">
                    <p className="truncate font-medium" title={r.name}>
                      {r.name}
                    </p>
                    {r.extra && <p className="text-muted truncate text-[12px]">{r.extra}</p>}
                  </Td>
                  <Td className="text-end tabular-nums">{n(r.opens)}</Td>
                  <Td className="text-end tabular-nums">{n(r.viewers)}</Td>
                  <Td className="text-end font-semibold tabular-nums">{n(r.uses)}</Td>
                  <Td className="text-end tabular-nums">{pct(r.conversion)}</Td>
                  <Td className="text-end tabular-nums">{qar(r.savings)}</Td>
                  <Td className="text-[13px]">
                    <When iso={r.lastAt} />
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
          <Pagination page={page} pageSize={pageSize} total={data.total} onPageChange={setPage} onPageSizeChange={setPageSize} />
        </>
      )}
    </div>
  );
}

/** App Usage › Member activity: per member, everything they did in the period. A row opens the member. */
export function MemberActivityTab({ period }) {
  const t = useTranslations("reports.usage");
  const format = useFormatter();
  const router = useRouter();
  const errorMessage = useErrorMessage();
  const [search, setSearch] = useState("");
  const debounced = useDebouncedValue(search.trim(), 300);
  const [sort, setSort] = useState({ by: "opens", dir: "desc" });
  const { page, setPage, pageSize, setPageSize, resetPage } = usePagination("usage-member-activity");
  const query = { ...period, search: debounced || undefined, sortBy: sort.by, sortDir: sort.dir };
  const { data, isPending, isError, error } = useUsage("members", { ...query, page, pageSize });
  const onSort = (column) => {
    setSort((s) => ({ by: column, dir: s.by === column && s.dir === "desc" ? "asc" : "desc" }));
    resetPage();
  };
  const sortProps = { sort, onSort };
  const n = (v) => format.number(v);
  const qar = (v) => format.number(v, { style: "currency", currency: "QAR", maximumFractionDigits: 0 });

  return (
    <div>
      <div className="border-line flex flex-wrap items-center justify-between gap-3 border-b px-5 py-3">
        <div className="relative w-full max-w-xs">
          <Search className="text-muted pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2" aria-hidden />
          <Input
            type="search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              resetPage();
            }}
            placeholder={t("searchMembers")}
            className="ps-9"
            aria-label={t("searchMembers")}
          />
        </div>
        <CsvButton
          onDownload={async () => {
            const rows = await allRows("members", query);
            downloadCsv(
              `member-activity-${period.dateFrom}-${period.dateTo}.csv`,
              [t("columns.member"), "Email", t("columns.categoryOpens"), t("columns.placeOpens"), t("columns.searches"), t("columns.uses"), t("columns.saved")],
              rows.map((r) => [r.member.name, r.member.email ?? r.member.phone ?? "", r.categoryOpens, r.placeOpens, r.searches, r.uses, r.savings]),
            );
          }}
        />
      </div>
      {isPending ? (
        <div className="grid h-40 place-items-center">
          <Spinner />
        </div>
      ) : isError ? (
        <StateMessage icon={AlertCircle} title={t("loadFailed")} description={errorMessage(error)} />
      ) : data.items.length === 0 ? (
        <StateMessage icon={Users} title={debounced ? t("noMatch") : t("noUse")} />
      ) : (
        <>
          <Table className="min-w-[960px]">
            <thead>
              <tr>
                <SortableTh column="name" {...sortProps}>{t("columns.member")}</SortableTh>
                <SortableTh column="categoryOpens" {...sortProps} className="text-end">{t("columns.categoryOpens")}</SortableTh>
                <SortableTh column="placeOpens" {...sortProps} className="text-end">{t("columns.placeOpens")}</SortableTh>
                <SortableTh column="searches" {...sortProps} className="text-end">{t("columns.searches")}</SortableTh>
                <SortableTh column="uses" {...sortProps} className="text-end">{t("columns.uses")}</SortableTh>
                <SortableTh column="savings" {...sortProps} className="text-end">{t("columns.saved")}</SortableTh>
                <SortableTh column="last" {...sortProps}>{t("columns.lastActivity")}</SortableTh>
              </tr>
            </thead>
            <tbody>
              {data.items.map((r) => (
                <tr key={r.member.id} onClick={() => router.push(`/members/${r.member.id}`)} className="hover:bg-paper/50 cursor-pointer">
                  <Td>
                    <p className="font-medium">{r.member.name}</p>
                    <p className="text-muted text-[12px]" dir="ltr">
                      {r.member.email ?? r.member.phone}
                    </p>
                  </Td>
                  <Td className="text-end tabular-nums">{n(r.categoryOpens)}</Td>
                  <Td className="text-end tabular-nums">{n(r.placeOpens)}</Td>
                  <Td className="text-end tabular-nums">{n(r.searches)}</Td>
                  <Td className="text-end font-semibold tabular-nums">{n(r.uses)}</Td>
                  <Td className="text-end tabular-nums">{qar(r.savings)}</Td>
                  <Td className="text-[13px]">
                    <When iso={r.lastAt} />
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
          <Pagination page={page} pageSize={pageSize} total={data.total} onPageChange={setPage} onPageSizeChange={setPageSize} />
        </>
      )}
    </div>
  );
}
