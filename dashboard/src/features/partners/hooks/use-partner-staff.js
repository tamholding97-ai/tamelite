"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { partnerUsersService } from "@/services/partner-users.service";

export function usePartnerStaff(partnerId, enabled = true) {
  return useQuery({ queryKey: ["partner-staff", partnerId], queryFn: () => partnerUsersService.list(partnerId), enabled: Boolean(partnerId) && enabled });
}

function useStaffMutation(mutationFn) {
  const queryClient = useQueryClient();
  return useMutation({ mutationFn, onSuccess: () => queryClient.invalidateQueries({ queryKey: ["partner-staff"] }) });
}

export const useCreateStaff = () => useStaffMutation(partnerUsersService.create);
export const useUpdateStaff = () => useStaffMutation(partnerUsersService.update);
