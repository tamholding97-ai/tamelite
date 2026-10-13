"use client";

import { useQuery } from "@tanstack/react-query";
import { useLocale } from "next-intl";
import { dashboardService } from "@/services/dashboard.service";

export function useOverview() {
  const locale = useLocale();
  return useQuery({ queryKey: ["overview", locale], queryFn: dashboardService.overview });
}

/** Active members, the last 30 days day by day, this week's top, and alerts (needs members.view). */
export function useInsights({ enabled = true } = {}) {
  const locale = useLocale();
  return useQuery({ queryKey: ["overview", "insights", locale], queryFn: dashboardService.insights, enabled });
}
