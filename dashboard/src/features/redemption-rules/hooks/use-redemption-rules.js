"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale } from "next-intl";
import { redemptionRulesService } from "@/services/redemption-rules.service";

export function useRedemptionRules() {
  const locale = useLocale();
  return useQuery({ queryKey: ["redemption-rules", locale], queryFn: redemptionRulesService.list });
}

export function useUpdateRedemptionRule() {
  const queryClient = useQueryClient();
  return useMutation({ mutationFn: redemptionRulesService.update, onSuccess: () => queryClient.invalidateQueries({ queryKey: ["redemption-rules"] }) });
}
