"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale } from "next-intl";
import { trendingService } from "@/services/trending.service";

export function useTrending() {
  const locale = useLocale();
  return useQuery({ queryKey: ["trending-categories", locale], queryFn: trendingService.list });
}

function useTrendingMutation(mutationFn) {
  const queryClient = useQueryClient();
  return useMutation({ mutationFn, onSuccess: (data) => queryClient.setQueriesData({ queryKey: ["trending-categories"] }, data) });
}

export const useSetTrendingMode = () => useTrendingMutation(trendingService.setMode);
export const useOrderPinned = () => useTrendingMutation(trendingService.order);
