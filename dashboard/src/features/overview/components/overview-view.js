"use client";

import { useTranslations } from "next-intl";
import { AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Panel } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { useAuth } from "@/features/auth/auth-provider";
import { useErrorMessage } from "@/hooks/use-error-message";
import { useOverview } from "../hooks/use-overview";
import { GrowthChart } from "./growth-chart";
import { HeroBanner } from "./hero-banner";
import { InsightsPanel } from "./insights-panel";
import { KpiCards } from "./kpi-cards";
import { RecentCardRequests } from "./recent-card-requests";
import { SubscriptionsDonut } from "./subscriptions-donut";

export function OverviewView() {
  const t = useTranslations();
  const { user, can } = useAuth();
  const { data, isPending, isError, error, refetch } = useOverview();
  const errorMessage = useErrorMessage();

  if (isPending) {
    return (
      <Panel className="grid h-72 place-items-center">
        <Spinner label={t("common.loading")} />
      </Panel>
    );
  }

  if (isError) {
    return (
      <Panel>
        <StateMessage
          icon={AlertCircle}
          title={t("overview.loadFailed")}
          description={errorMessage(error)}
          action={<Button variant="secondary" onClick={() => refetch()}>{t("common.retry")}</Button>}
        />
      </Panel>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <HeroBanner
        firstName={user?.name?.split(" ")[0]}
        activeMembers={data.activeMembers}
        monthlyRevenue={data.monthlyRevenue}
      />
      <KpiCards kpis={data.kpis} />
      <div className="grid gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(300px,1fr)]">
        <GrowthChart data={data.growth} />
        <SubscriptionsDonut data={data.subscriptions} />
      </div>
      {can("members.view") && <InsightsPanel />}
      {can("cardRequests.view") && <RecentCardRequests />}
    </div>
  );
}
