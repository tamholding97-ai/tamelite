"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale } from "next-intl";
import { membersService } from "@/services/members.service";

export function useMembers(params, { enabled = true } = {}) {
  const locale = useLocale();
  return useQuery({
    queryKey: ["members", locale, params],
    queryFn: () => membersService.list(params),
    placeholderData: keepPreviousData,
    enabled,
  });
}

/** How many members are in each segment (inactive, expiring, neverRedeemed, topSavers). */
export function useMemberSegments() {
  return useQuery({ queryKey: ["members", "segments"], queryFn: () => membersService.segments() });
}

/** The member's card (3D view on their page). Refetched every 50 minutes: its photo links last an hour. */
export function useMemberCard(id) {
  return useQuery({ queryKey: ["members", "card", id], queryFn: () => membersService.card(id), refetchInterval: 50 * 60_000 });
}

export function useMemberProfile(id) {
  const locale = useLocale();
  return useQuery({ queryKey: ["members", "profile", id, locale], queryFn: () => membersService.profile(id) });
}

export function useMemberSection(id, section, page, pageSize) {
  const locale = useLocale();
  return useQuery({
    queryKey: ["members", "history", id, section, page, pageSize, locale],
    queryFn: () => membersService.history(id, section, { page, pageSize }),
    placeholderData: keepPreviousData,
  });
}

function useMemberChange(mutationFn) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["members"] });
      queryClient.invalidateQueries({ queryKey: ["card-types"] });
      queryClient.invalidateQueries({ queryKey: ["overview"] });
    },
  });
}

export const useUpdateMember = () => useMemberChange(({ id, ...payload }) => membersService.update(id, payload));
export const useRenewMember = () => useMemberChange(({ id, period }) => membersService.renew(id, period));
export const useDisableMemberTwoFactor = () => useMemberChange((id) => membersService.disableTwoFactor(id));
export const useChangeMemberStatus = () => useMemberChange(({ id, ...payload }) => membersService.changeStatus(id, payload));
