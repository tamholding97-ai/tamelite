"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { redemptionsService } from "@/services/redemptions.service";

export function useRedemptions(query) {
  return useQuery({
    queryKey: ["redemptions", query],
    queryFn: () => redemptionsService.list(query),
    // Keep the rows while paging or searching, not across tabs
    placeholderData: (previous, previousQuery) => (previousQuery?.queryKey[1]?.status === query.status ? keepPreviousData(previous) : undefined),
  });
}

export function useScans(query, enabled = true) {
  return useQuery({ queryKey: ["redemption-scans", query], queryFn: () => redemptionsService.scans(query), placeholderData: keepPreviousData, enabled });
}

export function useRedemptionsByPartner(query, enabled = true) {
  return useQuery({ queryKey: ["redemptions-by-partner", query], queryFn: () => redemptionsService.byPartner(query), placeholderData: keepPreviousData, enabled });
}

export function useVoidRedemption() {
  const queryClient = useQueryClient();
  return useMutation({ mutationFn: redemptionsService.void, onSuccess: () => queryClient.invalidateQueries({ queryKey: ["redemptions"] }) });
}
