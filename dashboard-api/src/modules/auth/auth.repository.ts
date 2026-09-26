import { db, queryOne, type Queryable } from "@/lib/db";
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
            (SELECT password_changed_at FROM users WHERE id = sub.id) AS password_changed_at,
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

export function findPasswordHash(id: string) {
  return queryOne<{ password_hash: string | null }>(`SELECT password_hash FROM users WHERE id = $1`, [id]);
}

/** New password: earlier sign-ins end, and any unused reset links stop working. */
export async function setPassword(id: string, passwordHash: string, q: Queryable = db) {
  await q.query(`UPDATE users SET password_hash = $2, password_changed_at = now() WHERE id = $1`, [id, passwordHash]);
  await q.query(
    `UPDATE admin_password_resets SET invalidated_at = now()
     WHERE user_id = $1 AND used_at IS NULL AND invalidated_at IS NULL`,
    [id],
  );
}

/** A new reset link replaces the admin's earlier unused ones. */
export async function insertPasswordReset(
  row: { userId: string; tokenHash: string; ip: string; minutes: number },
  q: Queryable = db,
) {
  await q.query(
    `UPDATE admin_password_resets SET invalidated_at = now()
     WHERE user_id = $1 AND used_at IS NULL AND invalidated_at IS NULL`,
    [row.userId],
  );
  await q.query(
    `INSERT INTO admin_password_resets (user_id, token_hash, requested_ip, expires_at)
     VALUES ($1, $2, $3, now() + make_interval(mins => $4))`,
    [row.userId, row.tokenHash, row.ip, row.minutes],
  );
}

/** The reset link's row and its admin, locked, if it can still be used. */
export function findUsableReset(tokenHash: string, q: Queryable) {
  return q
    .query<{ id: string; user_id: string; status: string }>(
      `SELECT r.id, r.user_id, u.status
       FROM admin_password_resets r JOIN users u ON u.id = r.user_id
       WHERE r.token_hash = $1 AND r.used_at IS NULL AND r.invalidated_at IS NULL AND r.expires_at > now()
       FOR UPDATE OF r`,
      [tokenHash],
    )
    .then((r) => r.rows[0] ?? null);
}

export async function markResetUsed(id: string, q: Queryable) {
  await q.query(`UPDATE admin_password_resets SET used_at = now() WHERE id = $1`, [id]);
}
