"use client";

import { useQuery } from "@tanstack/react-query";
import { useLocale } from "next-intl";
import { rolesService } from "@/services/roles.service";

export function useRoles({ enabled = true } = {}) {
  const locale = useLocale();
  return useQuery({ queryKey: ["roles", locale], queryFn: rolesService.list, enabled });
}
