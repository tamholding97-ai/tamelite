import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";
import type { ClientInfo } from "@/lib/client-info";
import { queryOne, withTransaction } from "@/lib/db";
import { AppError, Errors } from "@/lib/errors";
import { signPartnerAppToken, verifyPartnerAppToken } from "@/lib/partner-app-jwt";
import { pictureUrl } from "@/lib/flat";
import { picturesFor } from "@/lib/media";
import { verifyPassword } from "@/lib/password";
import { hitRateLimit } from "@/lib/rate-limit";
import { hashToken, newRefreshToken } from "@/lib/secrets";
import { env } from "@/config/env";
import { publicRoute, type PublicContext, type RouteOptions } from "@/middleware/route";

// Partner app sign-in: a partner's staff account (made by the super admin in the dashboard), email
// and password. Tokens are separate from members' (see lib/partner-app-jwt). The refresh token is
// rotated on every use; using an old one again ends that sign-in everywhere.

export interface PartnerUser {
  id: string;
  name: string;
  email: string;
  partnerId: string;
  partnerName: string;
  partnerActive: boolean;
  branchId: string | null;
  branchName: string | null;
}

type UserRow = {
  id: string;
  name: string;
  email: string;
  password_hash: string;
  status: "active" | "inactive";
  password_changed_at: Date;
  partner_id: string;
  partner_name: string;
  partner_status: string;
  branch_id: string | null;
  branch_name: string | null;
};

const USER_SELECT = `
  SELECT u.id, u.name, u.email, u.password_hash, u.status, u.password_changed_at, u.partner_id, p.name_en AS partner_name,
         p.status AS partner_status, u.branch_id, b.name_en AS branch_name
  FROM partner_users u JOIN partners p ON p.id = u.partner_id LEFT JOIN partner_branches b ON b.id = u.branch_id AND b.status = 'active'`;

const toUser = (r: UserRow): PartnerUser => ({
  id: r.id,
  name: r.name,
  email: r.email,
  partnerId: r.partner_id,
  partnerName: r.partner_name,
  partnerActive: r.partner_status === "active",
  branchId: r.branch_name ? r.branch_id : null,
  branchName: r.branch_name,
});

const inactive = () => new AppError("PARTNER_USER_INACTIVE", "This account is switched off. Ask TAM Elite for help.", 401);

/** The signed-in staff member (Authorization: Bearer <partnerUser access token>). */
export async function authenticatePartnerUser(req: NextRequest): Promise<PartnerUser> {
  const [scheme, token] = (req.headers.get("authorization") ?? "").split(" ");
  if (scheme?.toLowerCase() !== "bearer" || !token) throw Errors.authRequired();
  const { partnerUserId, issuedAt } = await verifyPartnerAppToken(token);
  const row = await queryOne<UserRow>(`${USER_SELECT} WHERE u.id = $1`, [partnerUserId]);
  if (!row) throw Errors.tokenInvalid();
  if (row.status !== "active") throw inactive();
  // A new password ends earlier sign-ins
  if (issuedAt * 1000 < Math.floor(row.password_changed_at.getTime() / 1000) * 1000) throw Errors.tokenInvalid();
  return toUser(row);
}

export interface PartnerAppContext extends PublicContext {
  partnerUser: PartnerUser;
}

/** A route for the partner app (no app-version check: it's another app). */
export function partnerAppRoute(fn: (ctx: PartnerAppContext) => Promise<Response>, options: RouteOptions = {}) {
  return publicRoute(
    async (ctx) => {
      const partnerUser = await authenticatePartnerUser(ctx.req);
      if (hitRateLimit(`partner-user:${partnerUser.id}`, 300, 60_000)) throw Errors.tooManyAttempts();
      return fn({ ...ctx, partnerUser });
    },
    { ...options, skipVersionCheck: true },
  );
}

async function presentMe(user: PartnerUser) {
  const logos = await picturesFor("partner", [user.partnerId]);
  const logo = logos.get(user.partnerId)?.logo;
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    partnerId: user.partnerId,
    partnerName: user.partnerName,
    partnerLogo: pictureUrl(logo ?? null, "small"),
    partnerActive: user.partnerActive,
    /** The branch this account works at; null: any of the partner's branches (card scans ask which) */
    branchId: user.branchId,
    branchName: user.branchName,
  };
}

async function issueTokens(userId: string, familyId: string, deviceId: string | null, q: Parameters<Parameters<typeof withTransaction>[0]>[0] | null) {
  const refreshToken = newRefreshToken();
  const access = await signPartnerAppToken(userId, familyId);
  const run = (sql: string, values: unknown[]) => (q ? q.query<{ id: string }>(sql, values) : null);
  const text = `INSERT INTO partner_user_sessions (partner_user_id, family_id, token_hash, device_id, expires_at)
                VALUES ($1, $2, $3, $4, now() + make_interval(days => $5)) RETURNING id`;
  const values = [userId, familyId, hashToken(refreshToken), deviceId, env().REFRESH_TOKEN_DAYS];
  const result = q ? await run(text, values) : null;
  const id = result ? result.rows[0].id : (await queryOne<{ id: string }>(text, values))!.id;
  return { sessionId: id, tokens: { accessToken: access.token, expiresIn: access.expiresIn, refreshToken, tokenType: "Bearer" as const } };
}

function recordSignIn(input: { userId: string | null; email: string; success: boolean; code: string | null; ip: string; client: ClientInfo }) {
  return queryOne(
    `INSERT INTO partner_user_sign_ins (partner_user_id, email_attempted, success, failure_code, ip, device_id, platform, app_version)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [input.userId, input.email, input.success, input.code, input.ip, input.client.deviceId, input.client.platform, input.client.appVersion],
  );
}

export async function partnerAppLogin(email: string, password: string, ip: string, client: ClientInfo) {
  const key = email.toLowerCase();
  if (hitRateLimit(`partner-app-login:${key}`, 10, 15 * 60_000) || hitRateLimit(`partner-app-login-ip:${ip}`, 50, 15 * 60_000)) throw Errors.tooManyAttempts();
  const row = await queryOne<UserRow>(`${USER_SELECT} WHERE lower(u.email) = $1`, [key]);
  if (!row || !(await verifyPassword(password, row.password_hash))) {
    await recordSignIn({ userId: row?.id ?? null, email: key, success: false, code: "INVALID_CREDENTIALS", ip, client });
    throw new AppError("INVALID_CREDENTIALS", "Wrong email or password");
  }
  if (row.status !== "active") {
    await recordSignIn({ userId: row.id, email: key, success: false, code: "PARTNER_USER_INACTIVE", ip, client });
    throw new AppError("PARTNER_USER_INACTIVE", "This account is switched off. Ask TAM Elite for help.");
  }
  const { tokens } = await issueTokens(row.id, randomUUID(), client.deviceId, null);
  await queryOne(`UPDATE partner_users SET last_login_at = now() WHERE id = $1`, [row.id]);
  await recordSignIn({ userId: row.id, email: key, success: true, code: null, ip, client });
  return { ...tokens, user: await presentMe(toUser(row)) };
}

export async function partnerAppRefresh(refreshToken: string) {
  const result = await withTransaction(async (tx) => {
    const { rows } = await tx.query<{ id: string; partner_user_id: string; family_id: string; device_id: string | null; expired: boolean; revoked_at: Date | null; revoked_reason: string | null }>(
      `SELECT id, partner_user_id, family_id, device_id, expires_at <= now() AS expired, revoked_at, revoked_reason
       FROM partner_user_sessions WHERE token_hash = $1 FOR UPDATE`,
      [hashToken(refreshToken)],
    );
    const session = rows[0];
    if (!session) return { error: Errors.tokenInvalid() };
    if (session.revoked_at) {
      // An old (already rotated) token used again: someone may have copied it, so end the whole sign-in
      if (session.revoked_reason === "rotated") {
        await tx.query(`UPDATE partner_user_sessions SET revoked_at = now(), revoked_reason = 'reuse' WHERE family_id = $1 AND revoked_at IS NULL`, [session.family_id]);
      }
      return { error: Errors.tokenInvalid() };
    }
    if (session.expired) return { error: Errors.tokenExpired() };
    const { rows: users } = await tx.query<{ status: string }>(`SELECT status FROM partner_users WHERE id = $1`, [session.partner_user_id]);
    if (users[0]?.status !== "active") {
      await tx.query(`UPDATE partner_user_sessions SET revoked_at = now(), revoked_reason = 'inactive' WHERE family_id = $1 AND revoked_at IS NULL`, [session.family_id]);
      return { error: inactive() };
    }
    const issued = await issueTokens(session.partner_user_id, session.family_id, session.device_id, tx);
    await tx.query(`UPDATE partner_user_sessions SET revoked_at = now(), revoked_reason = 'rotated', replaced_by = $2, last_used_at = now() WHERE id = $1`, [
      session.id,
      issued.sessionId,
    ]);
    return { tokens: issued.tokens };
  });
  if ("error" in result) throw result.error;
  return result.tokens;
}

export async function partnerAppLogout(refreshToken: string) {
  await queryOne(
    `UPDATE partner_user_sessions SET revoked_at = now(), revoked_reason = 'logout'
     WHERE family_id = (SELECT family_id FROM partner_user_sessions WHERE token_hash = $1) AND revoked_at IS NULL`,
    [hashToken(refreshToken)],
  );
  return { signedOut: true };
}

export const partnerAppMe = (user: PartnerUser) => presentMe(user);
