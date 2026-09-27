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
