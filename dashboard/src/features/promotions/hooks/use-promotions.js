"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale } from "next-intl";
import { promotionsService } from "@/services/promotions.service";

export function usePromotions(params) {
  const locale = useLocale();
  return useQuery({ queryKey: ["promotions", locale, params], queryFn: () => promotionsService.list(params), placeholderData: keepPreviousData });
}

export function usePromotionPartners(enabled = true) {
  const locale = useLocale();
  return useQuery({ queryKey: ["promotions", "partners", locale], queryFn: promotionsService.partners, enabled });
}

function useChange(mutationFn) {
  const queryClient = useQueryClient();
  return useMutation({ mutationFn, onSuccess: () => queryClient.invalidateQueries({ queryKey: ["promotions"] }) });
}

export const useCreatePromotion = () => useChange(promotionsService.create);
export const useUpdatePromotion = () => useChange(promotionsService.update);
export const useRemovePromotion = () => useChange(promotionsService.remove);
