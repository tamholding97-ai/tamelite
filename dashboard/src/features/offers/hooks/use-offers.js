"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale } from "next-intl";
import { offersService } from "@/services/offers.service";

export function useOffers(query) {
  const locale = useLocale();
  return useQuery({ queryKey: ["offers", locale, query], queryFn: () => offersService.list(query), placeholderData: keepPreviousData });
}

// Under "offers", so saving an offer reloads it too
export function useOffer(id) {
  const locale = useLocale();
  return useQuery({ queryKey: ["offers", locale, "detail", id], queryFn: () => offersService.get(id), enabled: Boolean(id) });
}

function useOfferMutation(mutationFn) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    // Waits for the offers to reload, so editing again right away shows what was just saved
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["partners"] });
      queryClient.invalidateQueries({ queryKey: ["categories"] });
      return queryClient.invalidateQueries({ queryKey: ["offers"] });
    },
  });
}

export const useCreateOffer = () => useOfferMutation(offersService.create);
export const useUpdateOffer = () => useOfferMutation(({ id, ...payload }) => offersService.update(id, payload));
export const useDeactivateOffer = () => useOfferMutation((id) => offersService.deactivate(id));
