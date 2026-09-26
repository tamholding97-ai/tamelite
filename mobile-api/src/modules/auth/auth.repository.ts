import { db, queryOne, type Queryable } from "@/lib/db";
import type { MemberStatus } from "@/config/constants";
import type { MemberCredentials } from "./auth.types";

const PHONE_KEY = (column: string) => `regexp_replace(${column}, '[^0-9+]', '', 'g')`;
const CREDENTIALS = `SELECT id, name, email, status, password_hash, must_change_password, google_sub FROM members`;

// ---------------------------------------------------------------- members

export async function findAuthMemberById(id: string) {
  const row = await queryOne<{ id: string; name: string; email: string; status: MemberStatus; must_change_password: boolean }>(
    `SELECT id, name, email, status, must_change_password FROM members WHERE id = $1`,
    [id],
  );
  return row && { id: row.id, name: row.name, email: row.email, status: row.status, mustChangePassword: row.must_change_password };
}

/** The current (not deactivated) member with this email. A deactivated member's email is free again. */
export function findMemberByEmail(email: string, q: Queryable = db) {
  return queryOne<MemberCredentials>(`${CREDENTIALS} WHERE lower(email) = lower($1) AND status <> 'deactivated'`, [email], q);
}

export function findMemberByGoogleSub(sub: string, q: Queryable = db) {
  return queryOne<MemberCredentials>(`${CREDENTIALS} WHERE google_sub = $1`, [sub], q);
}

export function lockMemberCredentials(id: string, q: Queryable) {
  return queryOne<MemberCredentials>(`${CREDENTIALS} WHERE id = $1 FOR UPDATE`, [id], q);
}

/** Whether a current member already has this email / phone. */
export async function findMemberConflict(email: string, phone: string | null, q: Queryable = db) {
  const row = await queryOne<{ email: boolean; phone: boolean }>(
    `SELECT bool_or(lower(email) = lower($1)) AS email,
            bool_or($2::text IS NOT NULL AND ${PHONE_KEY("phone")} = ${PHONE_KEY("$2")}) AS phone
     FROM members
     WHERE status <> 'deactivated'
       AND (lower(email) = lower($1) OR ($2::text IS NOT NULL AND ${PHONE_KEY("phone")} = ${PHONE_KEY("$2")}))`,
    [email, phone],
    q,
  );
  return { email: Boolean(row?.email), phone: Boolean(row?.phone) };
}

/** A member who signed up in the app: "waiting" until they get a card. */
export async function insertAppMember(
  input: { name: string; email: string; phone: string | null; passwordHash: string | null; googleSub: string | null },
  q: Queryable = db,
) {
  const row = await queryOne<{ id: string }>(
    `INSERT INTO members (name, email, phone, status, source, password_hash, must_change_password, google_sub, password_changed_at)
     VALUES ($1, lower($2), $3, 'waiting', 'mobile_app', $4, false, $5, CASE WHEN $4::text IS NULL THEN NULL ELSE now() END)
     RETURNING id`,
    [input.name, input.email, input.phone, input.passwordHash, input.googleSub],
    q,
  );
  return row!.id;
}

export async function linkGoogleAccount(memberId: string, googleSub: string, q: Queryable = db) {
  await q.query(`UPDATE members SET google_sub = $2 WHERE id = $1`, [memberId, googleSub]);
}

export async function markSignedIn(memberId: string, q: Queryable = db) {
  await q.query(`UPDATE members SET last_login_at = now(), last_active_at = now() WHERE id = $1`, [memberId]);
}

/** Last activity for the dashboard; written at most once a minute per member. */
export async function markActive(memberId: string) {
  await db.query(
    `UPDATE members SET last_active_at = now()
     WHERE id = $1 AND (last_active_at IS NULL OR last_active_at < now() - interval '1 minute')`,
    [memberId],
  );
}

/** New password chosen by the member: the temporary-password flag clears. */
export async function setMemberPassword(memberId: string, passwordHash: string, q: Queryable) {
  await q.query(
    `UPDATE members SET password_hash = $2, must_change_password = false, password_changed_at = now() WHERE id = $1`,
    [memberId, passwordHash],
  );
}

// ---------------------------------------------------------------- sign-in history

export async function insertSignIn(
  row: {
    memberId: string | null;
    email: string | null;
    method: "password" | "google" | "register";
    success: boolean;
    failureCode?: string | null;
    sessionFamilyId?: string | null;
    deviceId: string | null;
    platform: string | null;
    deviceModel?: string | null;
    osVersion?: string | null;
    appVersion: string | null;
    locale: string | null;
    ip: string | null;
    userAgent: string | null;
  },
  q: Queryable = db,
) {
  await q.query(
    `INSERT INTO member_sign_ins (member_id, email_attempted, method, success, failure_code, session_family_id, device_id, platform,
                                  device_model, os_version, app_version, locale, ip, user_agent)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
    [
      row.memberId,
      row.email,
      row.method,
      row.success,
      row.failureCode ?? null,
      row.sessionFamilyId ?? null,
      row.deviceId,
      row.platform,
      row.deviceModel ?? null,
      row.osVersion ?? null,
      row.appVersion,
      row.locale,
      row.ip,
      row.userAgent?.slice(0, 500) ?? null,
    ],
  );
}

// ---------------------------------------------------------------- sessions (refresh tokens)

export async function insertSession(
  input: { memberId: string; familyId: string; tokenHash: string; deviceName?: string | null; deviceId?: string | null; days: number },
  q: Queryable = db,
) {
  const row = await queryOne<{ id: string; expires_at: Date }>(
    `INSERT INTO member_sessions (member_id, family_id, token_hash, device_name, device_id, expires_at)
     VALUES ($1, $2, $3, $4, $5, now() + make_interval(days => $6))
     RETURNING id, expires_at`,
    [input.memberId, input.familyId, input.tokenHash, input.deviceName ?? null, input.deviceId ?? null, input.days],
    q,
  );
  return row!;
}

export function lockSessionByHash(tokenHash: string, q: Queryable) {
  return queryOne<{
    id: string;
    member_id: string;
    family_id: string;
    device_name: string | null;
    device_id: string | null;
    expired: boolean;
    revoked_at: Date | null;
    revoked_reason: string | null;
  }>(
    `SELECT id, member_id, family_id, device_name, device_id, expires_at <= now() AS expired, revoked_at, revoked_reason
     FROM member_sessions WHERE token_hash = $1 FOR UPDATE`,
    [tokenHash],
    q,
  );
}

export async function revokeSession(id: string, reason: string, q: Queryable, replacedBy: string | null = null) {
  await q.query(
    `UPDATE member_sessions SET revoked_at = now(), revoked_reason = $2, replaced_by = $3, last_used_at = now()
     WHERE id = $1 AND revoked_at IS NULL`,
    [id, reason, replacedBy],
  );
}

export async function revokeFamily(familyId: string, reason: string, q: Queryable) {
  await q.query(`UPDATE member_sessions SET revoked_at = now(), revoked_reason = $2 WHERE family_id = $1 AND revoked_at IS NULL`, [familyId, reason]);
}

/** The device a sign-in (session family) came from, if the app sent X-Device-Id. */
export async function findFamilyDeviceId(familyId: string, q: Queryable) {
  const row = await queryOne<{ device_id: string | null }>(
    `SELECT device_id FROM member_sessions WHERE family_id = $1 AND device_id IS NOT NULL ORDER BY created_at DESC LIMIT 1`,
    [familyId],
    q,
  );
  return row?.device_id ?? null;
}

/** Signs the member out everywhere, optionally except the session family they're using now. */
export async function revokeMemberSessions(memberId: string, reason: string, q: Queryable, exceptFamily: string | null = null) {
  await q.query(
    `UPDATE member_sessions SET revoked_at = now(), revoked_reason = $2
     WHERE member_id = $1 AND revoked_at IS NULL AND ($3::uuid IS NULL OR family_id <> $3)`,
    [memberId, reason, exceptFamily],
  );
}

// ---------------------------------------------------------------- password reset codes

/** Older unused codes stop working when a new one is requested. */
export async function supersedeResetCodes(memberId: string, q: Queryable) {
  await q.query(
    `UPDATE member_password_resets SET superseded_at = now() WHERE member_id = $1 AND used_at IS NULL AND superseded_at IS NULL`,
    [memberId],
  );
}

export async function insertResetCode(input: { id: string; memberId: string; codeHash: string; minutes: number }, q: Queryable) {
  await q.query(
    `INSERT INTO member_password_resets (id, member_id, code_hash, expires_at) VALUES ($1, $2, $3, now() + make_interval(mins => $4))`,
    [input.id, input.memberId, input.codeHash, input.minutes],
  );
}

/** The member's latest code that can still be used. */
export function lockActiveResetCode(memberId: string, q: Queryable) {
  return queryOne<{ id: string; code_hash: string; attempts: number }>(
    `SELECT id, code_hash, attempts FROM member_password_resets
     WHERE member_id = $1 AND used_at IS NULL AND superseded_at IS NULL AND expires_at > now()
     ORDER BY created_at DESC LIMIT 1 FOR UPDATE`,
    [memberId],
    q,
  );
}

export async function countFailedResetAttempt(id: string, q: Queryable) {
  await q.query(`UPDATE member_password_resets SET attempts = attempts + 1 WHERE id = $1`, [id]);
}

export async function markResetCodeUsed(id: string, q: Queryable) {
  await q.query(`UPDATE member_password_resets SET used_at = now() WHERE id = $1`, [id]);
}
