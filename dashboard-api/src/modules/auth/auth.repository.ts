import { queryOne } from "@/lib/db";
import { SUPER_ADMIN_ROLE } from "@/config/constants";
import { USER_SELECT } from "@/modules/users/users.repository";
import type { AuthUser } from "./auth.types";

export function findLoginCandidate(email: string) {
  return queryOne<{ id: string; name: string; email: string; status: string; password_hash: string | null }>(
    `SELECT id, name, email, status, password_hash FROM users WHERE lower(email) = lower($1)`,
    [email],
  );
}

/** The admin plus their permission keys. The super admin role always resolves to every permission. */
export async function findAuthUserById(id: string): Promise<AuthUser | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  return queryOne<AuthUser>(
    `SELECT sub.*,
            CASE WHEN sub.role_key = $2
                 THEN ARRAY(SELECT p.key FROM permissions p ORDER BY p.sort_order)
                 ELSE ARRAY(SELECT rp.permission_key FROM role_permissions rp
                            JOIN permissions p ON p.key = rp.permission_key
                            WHERE rp.role_id = sub.role_id ORDER BY p.sort_order)
            END AS permissions
     FROM (${USER_SELECT} WHERE u.id = $1) AS sub`,
    [id, SUPER_ADMIN_ROLE],
  );
}

export async function recordLogin(id: string) {
  await queryOne(`UPDATE users SET last_login_at = now() WHERE id = $1`, [id]);
}
