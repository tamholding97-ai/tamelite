"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { periodsService } from "@/services/periods.service";

export function usePeriods({ enabled = true } = {}) {
  const locale = useLocale();
  return useQuery({ queryKey: ["periods", locale], queryFn: periodsService.list, enabled, staleTime: 60_000 });
}

/**
 * A period's name from its key ("1_year" -> "1 year" / "سنة واحدة"), from the Periods list, falling
 * back to the built-in names while it loads.
 */
export function usePeriodName() {
  const t = useTranslations("membership.periods");
  const { data: periods } = usePeriods();
  return (key) => {
    if (!key) return "";
    const period = periods?.find((p) => p.key === key);
    if (period) return period.name;
    return t.has(key) ? t(key) : key;
  };
}

function usePeriodMutation(mutationFn) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["periods"] });
      // Plans show period names and only active periods
      queryClient.invalidateQueries({ queryKey: ["card-types"] });
      queryClient.invalidateQueries({ queryKey: ["subscription-plans"] });
    },
  });
}

export const useCreatePeriod = () => usePeriodMutation(periodsService.create);
export const useUpdatePeriod = () => usePeriodMutation(({ key, ...payload }) => periodsService.update(key, payload));
export const useDeactivatePeriod = () => usePeriodMutation((key) => periodsService.deactivate(key));
