"use client";

import { useTranslations } from "next-intl";
import { ChevronRight } from "lucide-react";
import { Panel } from "@/components/ui/panel";
import { Link } from "@/i18n/navigation";
import { CardRequestsTable } from "@/features/card-requests/components/card-requests-table";
import { useCardRequests } from "@/features/card-requests/hooks/use-card-requests";

export function RecentCardRequests() {
  const t = useTranslations("cardRequests");
  const query = useCardRequests({ limit: 5, sortBy: "requestedAt", sortDir: "desc", pendingFirst: false });

  return (
    <Panel>
      <header className="flex items-center justify-between gap-3 border-b border-line px-5 py-4">
        <h2 className="text-[15px] font-bold">{t("recentTitle")}</h2>
        <Link href="/card-requests" className="inline-flex items-center gap-1 text-xs font-bold text-brand hover:underline">
          {t("viewAll")}
          <ChevronRight className="size-3.5 rtl:rotate-180" aria-hidden />
        </Link>
      </header>
      <CardRequestsTable query={query} />
    </Panel>
  );
}
