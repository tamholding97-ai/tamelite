"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale } from "next-intl";
import { locationsService } from "@/services/locations.service";

export function useLocations(params) {
  const locale = useLocale();
  return useQuery({ queryKey: ["locations", locale, params], queryFn: () => locationsService.list(params), placeholderData: keepPreviousData });
}

/** The active locations, for the branch form's dropdown. */
export function useLocationOptions(enabled = true) {
  const locale = useLocale();
  return useQuery({ queryKey: ["locations", "options", locale], queryFn: locationsService.options, enabled });
}

/** One location, for its page. */
export function useLocation(id) {
  const locale = useLocale();
  return useQuery({ queryKey: ["locations", "one", id, locale], queryFn: () => locationsService.get(id) });
}

/** The branches in a location, grouped by partner. */
export function useLocationBranches(id) {
  const locale = useLocale();
  return useQuery({ queryKey: ["locations", "branches", id, locale], queryFn: () => locationsService.branches(id) });
}

function useChange(mutationFn) {
  const queryClient = useQueryClient();
  return useMutation({ mutationFn, onSuccess: () => queryClient.invalidateQueries({ queryKey: ["locations"] }) });
}

export const useCreateLocation = () => useChange(locationsService.create);
export const useUpdateLocation = () => useChange(locationsService.update);
export const useRemoveLocation = () => useChange(locationsService.remove);
