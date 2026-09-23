"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { PageHeader } from "@/components/layout/page-header";
import { Panel } from "@/components/ui/panel";
import { cn } from "@/lib/cn";
import { useCardRequests } from "../hooks/use-card-requests";
import { CardRequestsTable } from "./card-requests-table";

const FILTERS = ["", "pending", "approved", "rejected"];

export function CardRequestsView() {
  const t = useTranslations("cardRequests");
  const [status, setStatus] = useState("");
  const query = useCardRequests({ limit: 100, status });

  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <Panel>
        <div role="tablist" aria-label={t("filterLabel")} className="flex flex-wrap gap-1.5 border-b border-line px-5 py-3">
          {FILTERS.map((value) => (
            <button
              key={value || "all"}
              role="tab"
              aria-selected={status === value}
              onClick={() => setStatus(value)}
              className={cn(
                "h-8 rounded-full px-3.5 text-[13px] font-semibold transition-colors",
                status === value ? "bg-brand text-white" : "text-muted hover:bg-paper",
              )}
            >
              {value ? t(`status.${value}`) : t("all")}
            </button>
          ))}
        </div>
        <CardRequestsTable query={query} />
      </Panel>
    </>
  );
}
