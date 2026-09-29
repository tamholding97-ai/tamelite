"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useLocale } from "next-intl";
import { reportsService } from "@/services/reports.service";

export function useMemberUsage(query) {
  const locale = useLocale();
  return useQuery({ queryKey: ["reports", "category-usage", "members", locale, query], queryFn: () => reportsService.memberUsage(query), placeholderData: keepPreviousData });
}

export function useMemberUsageDetail(id, query) {
  const locale = useLocale();
  return useQuery({
    queryKey: ["reports", "category-usage", "member", locale, id, query],
    queryFn: () => reportsService.memberUsageDetail(id, query),
    enabled: Boolean(id),
  });
}

export function useCategoryUsage(query) {
  const locale = useLocale();
  return useQuery({ queryKey: ["reports", "category-usage", "categories", locale, query], queryFn: () => reportsService.categoryUsage(query), placeholderData: keepPreviousData });
}

export function useCategoryMembers(id, query) {
  const locale = useLocale();
  return useQuery({
    queryKey: ["reports", "category-usage", "category-members", locale, id, query],
    queryFn: () => reportsService.categoryMembers(id, query),
    enabled: Boolean(id),
    placeholderData: keepPreviousData,
  });
}
