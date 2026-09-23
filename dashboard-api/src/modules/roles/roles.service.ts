import type { Locale } from "@/config/constants";
import { localized } from "@/lib/locale";
import { listRolesWithCounts } from "./roles.repository";
import type { Role, RoleRow, RoleWithCounts } from "./roles.types";

export function presentRole(row: RoleRow, locale: Locale): Role {
  return {
    id: row.id,
    key: row.key,
    name: localized(row as unknown as Record<string, unknown>, "name", locale),
    description: localized(row as unknown as Record<string, unknown>, "description", locale),
  };
}

export async function getRoles(locale: Locale): Promise<RoleWithCounts[]> {
  const rows = await listRolesWithCounts();
  return rows.map((row) => ({
    ...presentRole(row, locale),
    userCount: row.user_count,
    permissionCount: row.permission_count,
  }));
}
