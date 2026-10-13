"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useLocale } from "next-intl";
import { reportsService } from "@/services/reports.service";

const keep = { placeholderData: keepPreviousData };

export function useOfferUse(query) {
  const locale = useLocale();
  return useQuery({ queryKey: ["reports", "offer-use", locale, query], queryFn: () => reportsService.offerUse(query), ...keep });
}

export function useOfferUseList(query) {
  const locale = useLocale();
  return useQuery({ queryKey: ["reports", "offer-use", "list", locale, query], queryFn: () => reportsService.offerUseList(query), ...keep });
}

/** kind: partners | branches | offers | members */
export function useUsage(kind, query) {
  const locale = useLocale();
  return useQuery({ queryKey: ["reports", "usage", kind, locale, query], queryFn: () => reportsService.usage(kind, query), ...keep });
}

export function useLocationsReport(query) {
  const locale = useLocale();
  return useQuery({ queryKey: ["reports", "locations", locale, query], queryFn: () => reportsService.locations(query), ...keep });
}

export function useLocationReport(id, query) {
  const locale = useLocale();
  return useQuery({ queryKey: ["reports", "location", id, locale, query], queryFn: () => reportsService.location(id, query), ...keep, enabled: Boolean(id) });
}
