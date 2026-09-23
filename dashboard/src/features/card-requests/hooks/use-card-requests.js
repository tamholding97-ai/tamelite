"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale } from "next-intl";
import { cardRequestsService } from "@/services/card-requests.service";

export function useCardRequests(params = {}) {
  const locale = useLocale();
  return useQuery({
    queryKey: ["card-requests", locale, params],
    queryFn: () => cardRequestsService.list(params),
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

export function useReviewCardRequest() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...payload }) => cardRequestsService.review(id, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["card-requests"] });
      queryClient.invalidateQueries({ queryKey: ["overview"] });
    },
  });
}
