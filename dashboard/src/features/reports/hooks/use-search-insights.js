"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { reportsService } from "@/services/reports.service";

/** Search Insights for a period ({ dateFrom, dateTo }). */
export function useSearchInsights(period) {
  return useQuery({ queryKey: ["reports", "searches", period], queryFn: () => reportsService.searches(period), placeholderData: keepPreviousData });
}
