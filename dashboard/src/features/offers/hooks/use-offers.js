"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale } from "next-intl";
import { offersService } from "@/services/offers.service";

export function useOffers(query) {
  const locale = useLocale();
  return useQuery({ queryKey: ["offers", locale, query], queryFn: () => offersService.list(query), placeholderData: keepPreviousData });
}

function useOfferMutation(mutationFn) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["offers"] });
      queryClient.invalidateQueries({ queryKey: ["partners"] });
      queryClient.invalidateQueries({ queryKey: ["categories"] });
    },
  });
}

export const useCreateOffer = () => useOfferMutation(offersService.create);
export const useUpdateOffer = () => useOfferMutation(({ id, ...payload }) => offersService.update(id, payload));
export const useDeactivateOffer = () => useOfferMutation((id) => offersService.deactivate(id));
