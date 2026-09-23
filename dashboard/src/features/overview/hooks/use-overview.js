"use client";

import { useQuery } from "@tanstack/react-query";
import { useLocale } from "next-intl";
import { dashboardService } from "@/services/dashboard.service";

export function useOverview() {
  const locale = useLocale();
  return useQuery({ queryKey: ["overview", locale], queryFn: dashboardService.overview });
}
