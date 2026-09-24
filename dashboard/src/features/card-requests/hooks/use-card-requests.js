"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale } from "next-intl";
import { cardRequestsService } from "@/services/card-requests.service";

export function useCardRequests(params = {}) {
  const locale = useLocale();
  return useQuery({
    queryKey: ["card-requests", locale, params],
    queryFn: () => cardRequestsService.list(params),
    placeholderData: keepPreviousData,
  });
}

export function useCreateCardRequest() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: cardRequestsService.create,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["card-requests"] });
      queryClient.invalidateQueries({ queryKey: ["overview"] });
    },
  });
}

function useCardRequestChange(mutationFn) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["card-requests"] });
      queryClient.invalidateQueries({ queryKey: ["card-types"] });
      queryClient.invalidateQueries({ queryKey: ["overview"] });
    },
  });
}

export const useUpdateCardRequest = () => useCardRequestChange(({ id, ...payload }) => cardRequestsService.update(id, payload));
export const useDeleteCardRequest = () => useCardRequestChange((id) => cardRequestsService.remove(id));

// The row's Resend button disappears once the member has changed their password; refetch to know
export const useResendPassword = () => useCardRequestChange((id) => cardRequestsService.resendPassword(id));

export function useReviewCardRequest() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...payload }) => cardRequestsService.review(id, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["card-requests"] });
      queryClient.invalidateQueries({ queryKey: ["members"] });
      queryClient.invalidateQueries({ queryKey: ["card-types"] });
      queryClient.invalidateQueries({ queryKey: ["overview"] });
    },
  });
}
