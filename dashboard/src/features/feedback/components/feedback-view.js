"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { useFormatter, useNow, useTranslations } from "next-intl";
import { AlertCircle, Inbox, Paperclip, Search } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { Pagination, usePagination } from "@/components/ui/pagination";
import { Panel } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { StatusTabs } from "@/components/ui/status-tabs";
import { Table, Td, Th } from "@/components/ui/table";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useErrorMessage } from "@/hooks/use-error-message";
import { useRouter } from "@/i18n/navigation";
import { cn } from "@/lib/cn";
import { FEATURES } from "@/lib/features";
import { useAppFeedbackList, useTicketAssignees, useTicketList, useTicketStats } from "../hooks/use-feedback";
import { AppFeedbackTab } from "./app-feedback-tab";
import { CATEGORIES, PRIORITIES, PriorityBadge, StatusBadge } from "./feedback-bits";

// The views: everything, what needs a reply (the member wrote last), not opened yet, mine, and each status
const VIEWS = ["needsReply", "all", "unread", "mine", "new", "in_progress", "waiting_member", "resolved", "closed"];
const VIEW_COUNT = { all: "total", needsReply: "needsReply", unread: "unread", mine: "mine", new: "new", in_progress: "inProgress", waiting_member: "waitingMember", resolved: "resolved", closed: "closed" };

const TABS = ["feedback", "support"];

/**
 * Feedback & Support, two tabs: Feedback (one-way feedback from the app, read and marked reviewed; opens
 * first) and Support (problems and questions from the app, one ticket each, answered here). The tab is in
 * the address (?tab=support), so a refresh or the back arrow keeps it. With support tickets switched off
 * (FEATURES.supportTickets), just the feedback, no tabs.
 */
export function FeedbackView() {
  return FEATURES.supportTickets ? <FeedbackAndSupport /> : <FeedbackOnly />;
}

function FeedbackOnly() {
  const t = useTranslations("feedback");
  return (
    <>
      <PageHeader title={t("app.title")} description={t("descriptionFeedbackOnly")} />
      <AppFeedbackTab />
    </>
  );
}

function FeedbackAndSupport() {
  const t = useTranslations("feedback");
  const format = useFormatter();
  const router = useRouter();
  const params = useSearchParams();
  const tab = params.get("tab") === "support" ? "support" : "feedback";
  const { data: stats } = useTicketStats();
  const { data: fresh } = useAppFeedbackList({ view: "new", page: 1, pageSize: 1 });
  const count = { support: stats?.needsReply, feedback: fresh?.counts.new };
  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <div role="tablist" aria-label={t("title")} className="border-line scrollbar-none mb-5 flex gap-1 overflow-x-auto border-b">
        {TABS.map((key) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            onClick={() => router.replace(key === "feedback" ? "/feedback" : "/feedback?tab=support", { scroll: false })}
            className={cn(
              "-mb-px flex shrink-0 cursor-pointer items-center gap-2 border-b-2 px-3 pb-2.5 text-[14px] font-semibold whitespace-nowrap transition-colors",
              tab === key ? "border-brand text-brand" : "text-muted hover:text-ink border-transparent",
            )}
          >
            {t(`tabs.${key}`)}
            {count[key] > 0 && (
              <span className="bg-gold rounded-full px-1.5 text-[11px] leading-[18px] font-bold text-white" title={t(`tabs.${key}Count`, { count: count[key] })}>
                {format.number(count[key])}
              </span>
            )}
          </button>
        ))}
      </div>
      {tab === "feedback" ? <AppFeedbackTab /> : <SupportTab />}
    </>
  );
}

/**
 * Support: tickets, the latest activity first. Unread tickets (the member wrote since an admin last opened
 * it) are bold with a dot. A row opens the ticket: the conversation, replies, notes and its status.
 */
function SupportTab() {
  const t = useTranslations("feedback");
  const tc = useTranslations("common");
  const format = useFormatter();
  const now = useNow({ updateInterval: 60_000 });
  const router = useRouter();
  const errorMessage = useErrorMessage();
  const [view, setView] = useState("needsReply");
  const [filters, setFilters] = useState({ category: "", priority: "", assigned: "" });
  const [search, setSearch] = useState("");
  const debounced = useDebouncedValue(search.trim(), 300);
  const { page, setPage, pageSize, setPageSize, resetPage } = usePagination("feedback");
  const { data: stats } = useTicketStats();
  const { data: assignees } = useTicketAssignees();
  const query = { view, ...Object.fromEntries(Object.entries(filters).filter(([, v]) => v)), search: debounced || undefined, page, pageSize };
  const { data, isPending, isError, error, refetch, isFetching } = useTicketList(query);
  const set = (key) => (e) => {
    setFilters((f) => ({ ...f, [key]: e.target.value }));
    resetPage();
  };
  const n = (v) => format.number(v ?? 0);

  const tile = (label, value, onClick, tone) => (
    <button
      type="button"
      onClick={onClick}
      className="border-line bg-surface hover:border-brand/40 cursor-pointer rounded-xl border px-4 py-3 text-start transition-colors"
    >
      <p className="text-muted text-[12px] font-medium tracking-wide uppercase">{label}</p>
      <p className={cn("mt-1 text-2xl font-bold tabular-nums", tone ?? "text-ink")}>{value}</p>
    </button>
  );
  const pick = (v) => () => {
    setView(v);
    resetPage();
  };

  return (
    <>
      <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {tile(t("tiles.needsReply"), n(stats?.needsReply), pick("needsReply"), stats?.needsReply ? "text-danger" : undefined)}
        {tile(t("tiles.new"), n(stats?.new), pick("new"))}
        {tile(t("tiles.waiting"), n(stats?.waitingMember), pick("waiting_member"))}
        {tile(t("tiles.resolved"), n(stats?.resolved), pick("resolved"), "text-success")}
      </div>

      <Panel>
        <div className="border-line flex flex-wrap items-center justify-between gap-3 border-b px-5 py-3">
          <StatusTabs
            label={t("title")}
            value={view}
            onChange={(v) => {
              setView(v);
              resetPage();
            }}
            options={VIEWS.map((v) => ({ value: v, label: stats ? `${t(`views.${v}`)} (${n(stats[VIEW_COUNT[v]])})` : t(`views.${v}`) }))}
          />
          {isFetching && !isPending && <Spinner />}
        </div>
        <div className="border-line flex flex-wrap items-center gap-3 border-b px-5 py-3">
          <div className="relative w-full max-w-xs">
            <Search className="text-muted pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2" aria-hidden />
            <Input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                resetPage();
              }}
              placeholder={t("search")}
              aria-label={t("search")}
              className="ps-9"
            />
          </div>
          <Select value={filters.category} onChange={set("category")} className="w-auto min-w-40" aria-label={t("columns.category")}>
            <option value="">{t("filters.allCategories")}</option>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {t(`category.${c}`)}
              </option>
            ))}
          </Select>
          <Select value={filters.priority} onChange={set("priority")} className="w-auto min-w-36" aria-label={t("columns.priority")}>
            <option value="">{t("filters.allPriorities")}</option>
            {PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {t(`priority.${p}`)}
              </option>
            ))}
          </Select>
          <Select value={filters.assigned} onChange={set("assigned")} className="w-auto min-w-40" aria-label={t("columns.assigned")}>
            <option value="">{t("filters.anyone")}</option>
            <option value="me">{t("filters.me")}</option>
            <option value="none">{t("filters.unassigned")}</option>
            {(assignees?.items ?? []).map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </Select>
        </div>

        {isPending ? (
          <div className="grid h-48 place-items-center">
            <Spinner label={tc("loading")} />
          </div>
        ) : isError ? (
          <StateMessage icon={AlertCircle} title={t("loadFailed")} description={errorMessage(error)} action={<Button variant="secondary" onClick={() => refetch()}>{tc("retry")}</Button>} />
        ) : data.items.length === 0 ? (
          <StateMessage icon={Inbox} title={view === "needsReply" && !debounced ? t("emptyNeedsReply") : t("empty")} />
        ) : (
          <>
            <Table className="min-w-[1080px]">
              <thead>
                <tr>
                  <Th className="w-28">{t("columns.ticket")}</Th>
                  <Th>{t("columns.subject")}</Th>
                  <Th>{t("columns.member")}</Th>
                  <Th>{t("columns.category")}</Th>
                  <Th>{t("columns.priority")}</Th>
                  <Th>{t("columns.status")}</Th>
                  <Th>{t("columns.assigned")}</Th>
                  <Th>{t("columns.lastActivity")}</Th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((r) => (
                  <tr key={r.id} onClick={() => router.push(`/feedback/${r.id}`)} className={cn("hover:bg-paper/50 cursor-pointer", r.unread && "bg-brand-soft/30")}>
                    <Td className="font-mono text-[13px] whitespace-nowrap">
                      <span className="inline-flex items-center gap-2">
                        {r.unread ? <span className="bg-brand size-2 rounded-full" aria-label={t("unread")} /> : <span className="size-2" />}
                        {r.ticket}
                      </span>
                    </Td>
                    <Td className="max-w-96">
                      <p className={cn("truncate", r.unread ? "text-ink font-bold" : "font-medium")} title={r.subject}>
                        {r.subject}
                      </p>
                      <p className="text-muted flex items-center gap-1 truncate text-[12px]">
                        {r.attachments > 0 && <Paperclip className="size-3 shrink-0" aria-label={t("hasPictures")} />}
                        <span className="truncate">
                          {r.lastMessageFrom === "admin" ? `${t("you")}: ` : ""}
                          {r.preview}
                        </span>
                      </p>
                    </Td>
                    <Td>
                      <span className="flex items-center gap-2">
                        <Avatar name={r.member.name} className="size-7 text-[11px]" />
                        <span className="min-w-0">
                          <span className="block truncate text-[13px] font-medium">{r.member.name}</span>
                          <span className="text-muted block truncate text-[12px]" dir="ltr">
                            {r.member.email}
                          </span>
                        </span>
                      </span>
                    </Td>
                    <Td className="text-[13px] whitespace-nowrap">{t(`category.${r.category}`)}</Td>
                    <Td>
                      <PriorityBadge priority={r.priority} />
                    </Td>
                    <Td className="whitespace-nowrap">
                      <StatusBadge status={r.status} />
                      {r.needsReply && <p className="text-danger mt-0.5 text-[11px] font-semibold">{t("needsReply")}</p>}
                    </Td>
                    <Td className="text-[13px] whitespace-nowrap">{r.assignedTo?.name ?? <span className="text-muted">{t("unassigned")}</span>}</Td>
                    <Td className="text-[13px] whitespace-nowrap" title={format.dateTime(new Date(r.lastMessageAt), { dateStyle: "medium", timeStyle: "short" })}>
                      {format.relativeTime(new Date(r.lastMessageAt), now)}
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
            <Pagination page={page} pageSize={pageSize} total={data.total} onPageChange={setPage} onPageSizeChange={setPageSize} />
          </>
        )}
      </Panel>
    </>
  );
}
