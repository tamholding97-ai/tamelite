"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { PageHeader } from "@/components/layout/page-header";
import { Panel } from "@/components/ui/panel";
import { StatusTabs } from "@/components/ui/status-tabs";
import { CategoryUsageTab } from "./category-usage-tab";
import { EntityUsageTab, MemberActivityTab } from "./entity-usage-tab";
import { MemberUsageTab } from "./member-usage-tab";
import { usePeriod } from "./period-picker";

// The tabs: categories by member and by category; partners, branches and offers (opens, uses,
// conversion, savings); and everything each member did
const TABS = ["members", "categories", "partners", "branches", "offers", "memberActivity"];

/**
 * Reports › App Usage: how members use the app, for a period (default: the last 30 days): the
 * categories (by member, by category), partners, branches and offers they open and use, and each
 * member's activity.
 */
export function CategoryUsageView() {
  const t = useTranslations("reports.usage");
  const [tab, setTab] = useState("members");
  const [period, picker] = usePeriod("usage");

  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />

      {picker}

      <Panel>
        <div className="border-line border-b px-5 py-3">
          <StatusTabs
            label={t("title")}
            value={tab}
            onChange={setTab}
            options={TABS.map((value) => ({ value, label: t(`tabs.${value}`), tooltip: t(`tabs.${value}Tip`) }))}
          />
        </div>
        {tab === "members" ? (
          <MemberUsageTab period={period} />
        ) : tab === "categories" ? (
          <CategoryUsageTab period={period} />
        ) : tab === "memberActivity" ? (
          <MemberActivityTab period={period} />
        ) : (
          <EntityUsageTab key={tab} kind={tab} period={period} />
        )}
      </Panel>
      <p className="text-muted mt-3 text-xs">{t("footnote")}</p>
    </>
  );
}
