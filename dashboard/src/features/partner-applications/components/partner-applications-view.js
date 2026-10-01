"use client";

import { useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { AlertCircle, Inbox, Search } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Pagination, usePagination } from "@/components/ui/pagination";
import { Panel } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { StatusTabs } from "@/components/ui/status-tabs";
import { Table, Td, Th } from "@/components/ui/table";
import { useErrorMessage } from "@/hooks/use-error-message";
import { usePartnerApplications } from "../hooks/use-partner-applications";
import { ApplicationDialog } from "./application-dialog";

const TONE = { pending: "warning", approved: "success", rejected: "neutral" };

/** Applications sent from the app ("Apply to Become a Partner"): pending first, then approve or reject. */
export function PartnerApplicationsView() {
  const t = useTranslations("partnerApplications");
  const tc = useTranslations("common");
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  const [status, setStatus] = useState("pending");
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState(null);
  const { page, setPage, pageSize, setPageSize } = usePagination("partner-applications");
  const { data, isPending, isError, error, refetch } = usePartnerApplications({ status, search: search.trim() || undefined, page, pageSize });
  const counts = data?.counts;

  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <Panel>
        <div className="border-line flex flex-wrap items-center justify-between gap-3 border-b px-5 py-3">
          <StatusTabs
            label={t("statusLabel")}
            value={status}
            onChange={(next) => {
              setStatus(next);
              setPage(1);
            }}
            options={["pending", "approved", "rejected"].map((value) => ({
              value,
              label: `${t(`status.${value}`)}${counts ? ` (${format.number(counts[value])})` : ""}`,
            }))}
          />
          <div className="relative w-full max-w-xs">
            <Search className="text-muted pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2" aria-hidden />
            <Input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder={t("searchPlaceholder")}
              aria-label={t("searchPlaceholder")}
              className="ps-9"
            />
          </div>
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
          <StateMessage icon={Inbox} title={t(`empty.${status}`)} />
        ) : (
          <>
            <Table dense className="min-w-[860px]">
              <thead>
                <tr>
                  <Th>{t("columns.business")}</Th>
                  <Th className="text-end">{t("columns.locations")}</Th>
                  <Th>{t("columns.contact")}</Th>
                  <Th>{t("columns.submitted")}</Th>
                  <Th>{t("columns.status")}</Th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((a) => (
                  <tr
                    key={a.id}
                    tabIndex={0}
                    aria-label={t("openLabel", { name: a.businessName })}
                    onClick={() => setOpen(a)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setOpen(a);
                      }
                    }}
                    className="hover:bg-paper/50 focus-visible:bg-paper/50 cursor-pointer focus-visible:outline-none"
                  >
                    <Td>
                      <p className="text-ink font-medium">{a.businessName}</p>
                      <p className="text-muted text-[13px]">{a.category?.path.join(" › ") ?? "—"}</p>
                    </Td>
                    <Td className="text-end tabular-nums">{format.number(a.locationsCount)}</Td>
                    <Td className="text-[13px]">
                      <p>{a.contactName}</p>
                      <p className="text-muted" dir="ltr">
                        {a.phone} · {a.email}
                      </p>
                    </Td>
                    <Td className="text-muted text-[13px] whitespace-nowrap">
                      {format.dateTime(new Date(a.createdAt), { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" })}
                    </Td>
                    <Td>
                      <Badge tone={TONE[a.status]} dot>
                        {t(`status.${a.status}`)}
                      </Badge>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
            <Pagination page={page} pageSize={pageSize} total={data.total} onPageChange={setPage} onPageSizeChange={setPageSize} />
          </>
        )}
      </Panel>
      {open && <ApplicationDialog application={open} onClose={() => setOpen(null)} />}
    </>
  );
}
