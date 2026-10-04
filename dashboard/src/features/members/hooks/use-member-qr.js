"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { memberQrService } from "@/services/member-qr.service";

export function useMemberQr(memberId) {
  return useQuery({ queryKey: ["member-qr", memberId], queryFn: () => memberQrService.get(memberId), enabled: Boolean(memberId) });
}

export function useReplaceMemberQr() {
  const queryClient = useQueryClient();
  return useMutation({ mutationFn: memberQrService.replace, onSuccess: (data, vars) => queryClient.setQueryData(["member-qr", vars.memberId], data) });
}
