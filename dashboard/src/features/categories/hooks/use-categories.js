"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale } from "next-intl";
import { categoriesService } from "@/services/categories.service";

export function useCategories() {
  const locale = useLocale();
  return useQuery({ queryKey: ["categories", locale], queryFn: categoriesService.list });
}

export function useCategoryIcons() {
  return useQuery({ queryKey: ["categories", "icons"], queryFn: categoriesService.icons, staleTime: Infinity });
}

export function useTopScreens() {
  return useQuery({ queryKey: ["categories", "screens"], queryFn: categoriesService.screens });
}

function useCategoryMutation(mutationFn) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["categories"] }),
  });
}

export const useCreateCategory = () => useCategoryMutation(categoriesService.create);
export const useUpdateCategory = () => useCategoryMutation(({ id, ...payload }) => categoriesService.update(id, payload));
export const useDeactivateCategory = () => useCategoryMutation((id) => categoriesService.deactivate(id));
export const useReorderCategories = () => useCategoryMutation(({ parentId, ids }) => categoriesService.reorder(parentId, ids));
