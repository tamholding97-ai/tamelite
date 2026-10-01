"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale } from "next-intl";
import { partnerApplicationsService } from "@/services/partner-applications.service";

export function usePartnerApplications(query) {
  const locale = useLocale();
  return useQuery({
    queryKey: ["partner-applications", locale, query],
    queryFn: () => partnerApplicationsService.list(query),
    // Keep the rows while paging or searching, but not across tabs: a pending row must never show under "Approved"
    placeholderData: (previous, previousQuery) => (previousQuery?.queryKey[2]?.status === query.status ? keepPreviousData(previous) : undefined),
  });
}

function useDecision(mutationFn) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["partner-applications"] });
      queryClient.invalidateQueries({ queryKey: ["partners"] });
    },
  });
}

export const useApproveApplication = () => useDecision(partnerApplicationsService.approve);
export const useRejectApplication = () => useDecision(partnerApplicationsService.reject);
