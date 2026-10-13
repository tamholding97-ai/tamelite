"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale } from "next-intl";
import { partnersService } from "@/services/partners.service";

export function usePartners(query) {
  const locale = useLocale();
  return useQuery({ queryKey: ["partners", locale, query], queryFn: () => partnersService.list(query), placeholderData: keepPreviousData });
}

export function usePartner(id) {
  const locale = useLocale();
  return useQuery({ queryKey: ["partners", "one", id, locale], queryFn: () => partnersService.get(id), enabled: Boolean(id) });
}

/** How the partner is doing: views, uses and savings by month, and per offer. */
export function usePartnerPerformance(id) {
  const locale = useLocale();
  return useQuery({ queryKey: ["partners", "performance", id, locale], queryFn: () => partnersService.performance(id), enabled: Boolean(id) });
}

export function usePartnerOptions({ enabled = true } = {}) {
  const locale = useLocale();
  return useQuery({ queryKey: ["partners", "options", locale], queryFn: partnersService.options, enabled });
}

function usePartnerMutation(mutationFn) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["partners"] });
      queryClient.invalidateQueries({ queryKey: ["offers"] });
    },
  });
}

export const useCreatePartner = () => usePartnerMutation(partnersService.create);
export const useUpdatePartner = () => usePartnerMutation(({ id, ...payload }) => partnersService.update(id, payload));
export const useDeactivatePartner = () => usePartnerMutation((id) => partnersService.deactivate(id));

export function useBranches(partnerId) {
  const locale = useLocale();
  return useQuery({ queryKey: ["partners", "branches", partnerId, locale], queryFn: () => partnersService.branches(partnerId), enabled: Boolean(partnerId) });
}

export const useCreateBranch = () => usePartnerMutation(({ partnerId, ...payload }) => partnersService.createBranch(partnerId, payload));
export const useUpdateBranch = () => usePartnerMutation(({ partnerId, id, ...payload }) => partnersService.updateBranch(partnerId, id, payload));
export const useDeactivateBranch = () => usePartnerMutation(({ partnerId, id }) => partnersService.deactivateBranch(partnerId, id));
