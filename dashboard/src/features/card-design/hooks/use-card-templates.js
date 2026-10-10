"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale } from "next-intl";
import { cardTemplatesService } from "@/services/card-templates.service";

export function useCardTemplates() {
  const locale = useLocale();
  return useQuery({ queryKey: ["card-templates", locale], queryFn: cardTemplatesService.list });
}

function useInvalidate() {
  const queryClient = useQueryClient();
  return () => {
    queryClient.invalidateQueries({ queryKey: ["card-templates"] });
    // The artwork is also shown in Card Types
    queryClient.invalidateQueries({ queryKey: ["card-types"] });
  };
}

export function useUpdateCardTemplate() {
  const invalidate = useInvalidate();
  return useMutation({ mutationFn: cardTemplatesService.update, onSuccess: invalidate });
}

export function useResetCardTemplate() {
  const invalidate = useInvalidate();
  return useMutation({ mutationFn: cardTemplatesService.reset, onSuccess: invalidate });
}
