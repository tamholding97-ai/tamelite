"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale } from "next-intl";
import { cardTypesService } from "@/services/card-types.service";

export function useCardTypes({ includeInactive = false, enabled = true } = {}) {
  const locale = useLocale();
  return useQuery({
    queryKey: ["card-types", locale, { includeInactive }],
    queryFn: () => cardTypesService.list({ includeInactive }),
    enabled,
  });
}

function useCardTypeMutation(mutationFn) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["card-types"] });
      queryClient.invalidateQueries({ queryKey: ["subscription-plans"] });
      queryClient.invalidateQueries({ queryKey: ["overview"] });
    },
  });
}

export const useCreateCardType = () => useCardTypeMutation(cardTypesService.create);
export const useUpdateCardType = () => useCardTypeMutation(({ id, ...payload }) => cardTypesService.update(id, payload));
export const useDeactivateCardType = () => useCardTypeMutation((id) => cardTypesService.deactivate(id));
export const useReorderCardTypes = () => useCardTypeMutation((ids) => cardTypesService.reorder(ids));
export const useAddBenefit = () => useCardTypeMutation(({ cardTypeId, ...payload }) => cardTypesService.addBenefit(cardTypeId, payload));
export const useUpdateBenefit = () => useCardTypeMutation(({ id, ...payload }) => cardTypesService.updateBenefit(id, payload));

export function useSubscriptionPlans() {
  const locale = useLocale();
  return useQuery({ queryKey: ["subscription-plans", locale], queryFn: cardTypesService.plans });
}
