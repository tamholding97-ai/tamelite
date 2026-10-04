import { z } from "zod";
import { db, isUniqueViolation, queryOne, queryRows } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { hashPassword } from "@/lib/password";
import { created, ok } from "@/lib/response";
import { parseBody, route } from "@/middleware/route";
import { isUuid, personName, strongPassword } from "@/utils/validation";

// A partner's staff accounts for the partner app (scan members' QR codes and redeem offers). Made by
// the super admin; optionally tied to one branch. Never deleted: switched off (inactive).

const manage = { permission: "partnerUsers.manage" };

const email = z.string().trim().toLowerCase().email("Invalid email address").max(254);
const branchId = z.string().uuid().nullable();

const createBody = z.object({ name: personName, email, password: strongPassword, branchId: branchId.default(null) });
const updateBody = z
  .object({ name: personName, email, password: strongPassword, branchId, isActive: z.boolean() })
  .partial()
  .refine((v) => Object.keys(v).length > 0, "Nothing to update");

type Row = {
  id: string;
  partner_id: string;
  name: string;
  email: string;
  status: string;
  branch_id: string | null;
  branch_name: string | null;
  last_login_at: Date | null;
  created_at: Date;
  redemptions: number;
  scans: number;
};

const SELECT = `
  SELECT u.id, u.partner_id, u.name, u.email, u.status, u.branch_id, b.name_en AS branch_name, u.last_login_at, u.created_at,
         (SELECT count(*)::int FROM offer_redemptions r WHERE r.partner_user_id = u.id AND r.status = 'redeemed') AS redemptions,
         (SELECT count(*)::int FROM qr_scans s WHERE s.partner_user_id = u.id) AS scans
  FROM partner_users u LEFT JOIN partner_branches b ON b.id = u.branch_id`;

const present = (r: Row) => ({
  id: r.id,
  name: r.name,
  email: r.email,
  isActive: r.status === "active",
  /** The branch this account works at; null: any of the partner's branches (the app asks) */
  branch: r.branch_id ? { id: r.branch_id, name: r.branch_name } : null,
  lastLoginAt: r.last_login_at?.toISOString() ?? null,
  createdAt: r.created_at.toISOString(),
  scans: r.scans,
  redemptions: r.redemptions,
});

async function partnerOr404(id: string) {
  const row = isUuid(id) ? await queryOne<{ id: string }>(`SELECT id FROM partners WHERE id = $1`, [id]) : null;
  if (!row) throw new AppError("PARTNER_NOT_FOUND", "Partner not found");
}

async function checkBranch(partnerId: string, id: string | null) {
  if (!id) return;
  const row = await queryOne(`SELECT 1 FROM partner_branches WHERE id = $1 AND partner_id = $2`, [id, partnerId]);
  if (!row) throw new AppError("BRANCH_NOT_FOUND", "Branch not found");
}

const taken = (error: unknown) => (isUniqueViolation(error) ? new AppError("PARTNER_USER_EMAIL_TAKEN", "Another partner app account uses this email") : error);

async function staffOf(partnerId: string, id: string) {
  const row = isUuid(id) ? await queryOne<Row>(`${SELECT} WHERE u.id = $1 AND u.partner_id = $2`, [id, partnerId]) : null;
  if (!row) throw new AppError("PARTNER_USER_NOT_FOUND", "Account not found");
  return row;
}

// GET /api/v1/partners/:id/staff -> { items }
export const list = route<{ id: string }>(async ({ params }) => {
  await partnerOr404(params.id);
  const rows = await queryRows<Row>(`${SELECT} WHERE u.partner_id = $1 ORDER BY u.status, lower(u.name)`, [params.id]);
  return ok({ items: rows.map(present) });
}, manage);

// POST /api/v1/partners/:id/staff { name, email, password, branchId? }
export const create = route<{ id: string }>(async ({ req, params, user }) => {
  await partnerOr404(params.id);
  const body = await parseBody(req, createBody);
  await checkBranch(params.id, body.branchId);
  try {
    const row = await queryOne<{ id: string }>(
      `INSERT INTO partner_users (partner_id, branch_id, name, email, password_hash, created_by, updated_by) VALUES ($1, $2, $3, $4, $5, $6, $6) RETURNING id`,
      [params.id, body.branchId, body.name, body.email, await hashPassword(body.password), user.id],
    );
    return created(present(await staffOf(params.id, row!.id)));
  } catch (error) {
    throw taken(error);
  }
}, manage);

// PATCH /api/v1/partners/:id/staff/:staffId { name?, email?, password?, branchId?, isActive? }
// A new password or switching it off signs the account out of the partner app.
export const update = route<{ id: string; staffId: string }>(async ({ req, params, user }) => {
  const current = await staffOf(params.id, params.staffId);
  const body = await parseBody(req, updateBody);
  if (body.branchId !== undefined) await checkBranch(params.id, body.branchId);
  const sets: string[] = [];
  const values: unknown[] = [current.id];
  const set = (column: string, value: unknown) => {
    values.push(value);
    sets.push(`${column} = $${values.length}`);
  };
  if (body.name !== undefined) set("name", body.name);
  if (body.email !== undefined) set("email", body.email);
  if (body.branchId !== undefined) set("branch_id", body.branchId);
  if (body.isActive !== undefined) set("status", body.isActive ? "active" : "inactive");
  if (body.password !== undefined) {
    set("password_hash", await hashPassword(body.password));
    sets.push("password_changed_at = now()");
  }
  set("updated_by", user.id);
  try {
    await db.query(`UPDATE partner_users SET ${sets.join(", ")} WHERE id = $1`, values);
  } catch (error) {
    throw taken(error);
  }
  if (body.password !== undefined || body.isActive === false) {
    await db.query(`UPDATE partner_user_sessions SET revoked_at = now(), revoked_reason = 'admin' WHERE partner_user_id = $1 AND revoked_at IS NULL`, [current.id]);
  }
  return ok(present(await staffOf(params.id, current.id)));
}, manage);

// DELETE /api/v1/partners/:id/staff/:staffId -> switched off (kept)
export const remove = route<{ id: string; staffId: string }>(async ({ params, user }) => {
  const current = await staffOf(params.id, params.staffId);
  await db.query(`UPDATE partner_users SET status = 'inactive', updated_by = $2 WHERE id = $1`, [current.id, user.id]);
  await db.query(`UPDATE partner_user_sessions SET revoked_at = now(), revoked_reason = 'admin' WHERE partner_user_id = $1 AND revoked_at IS NULL`, [current.id]);
  return ok(present(await staffOf(params.id, current.id)));
}, manage);
