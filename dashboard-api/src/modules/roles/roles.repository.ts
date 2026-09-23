import { queryOne, queryRows, type Queryable, db } from "@/lib/db";
import { SUPER_ADMIN_ROLE } from "@/config/constants";
import type { RoleRow } from "./roles.types";

const ROLE_COLUMNS = "r.id, r.key, r.name_en, r.name_ar, r.description_en, r.description_ar";

export function listRoles(q: Queryable = db) {
  return queryRows<RoleRow>(`SELECT ${ROLE_COLUMNS} FROM roles r ORDER BY r.sort_order, r.name_en`, [], q);
}

export function listRolesWithCounts() {
  return queryRows<RoleRow & { user_count: number; permission_count: number }>(
    `SELECT ${ROLE_COLUMNS},
            (SELECT count(*)::int FROM users u WHERE u.role_id = r.id) AS user_count,
            CASE WHEN r.key = $1 THEN (SELECT count(*)::int FROM permissions)
                 ELSE (SELECT count(*)::int FROM role_permissions rp WHERE rp.role_id = r.id) END AS permission_count
     FROM roles r
     ORDER BY r.sort_order, r.name_en`,
    [SUPER_ADMIN_ROLE],
  );
}

export function findRoleById(id: string, q: Queryable = db) {
  return queryOne<RoleRow>(`SELECT ${ROLE_COLUMNS} FROM roles r WHERE r.id = $1`, [id], q);
}
