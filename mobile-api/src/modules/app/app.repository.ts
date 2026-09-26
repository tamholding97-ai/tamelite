import type { Queryable } from "@/lib/db";

/** Adds or raises a usage session and keeps the member's total in step. Returns the new total. */
export async function saveUsageSession(
  q: Queryable,
  row: {
    memberId: string;
    sessionId: string;
    startedAt: Date;
    durationSeconds: number;
    deviceId: string | null;
    platform: string | null;
    appVersion: string | null;
  },
) {
  const { rows } = await q.query<{ duration_seconds: number }>(
    `SELECT duration_seconds FROM member_app_sessions WHERE member_id = $1 AND client_session_id = $2 FOR UPDATE`,
    [row.memberId, row.sessionId],
  );
  const before = rows[0]?.duration_seconds ?? null;
  if (before === null) {
    await q.query(
      `INSERT INTO member_app_sessions (member_id, client_session_id, device_id, platform, app_version, started_at, duration_seconds)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (member_id, client_session_id) DO NOTHING`,
      [row.memberId, row.sessionId, row.deviceId, row.platform, row.appVersion, row.startedAt, row.durationSeconds],
    );
  } else if (row.durationSeconds > before) {
    await q.query(
      `UPDATE member_app_sessions SET duration_seconds = $3, last_reported_at = now(), app_version = COALESCE($4, app_version)
       WHERE member_id = $1 AND client_session_id = $2`,
      [row.memberId, row.sessionId, row.durationSeconds, row.appVersion],
    );
  }
  // Only the growth counts towards the total (reports can repeat or arrive out of order)
  const added = Math.max(0, row.durationSeconds - (before ?? 0));
  const { rows: totals } = await q.query<{ app_time_seconds: string }>(
    `UPDATE members SET app_time_seconds = app_time_seconds + $2, last_active_at = now() WHERE id = $1 RETURNING app_time_seconds`,
    [row.memberId, added],
  );
  return Number(totals[0]?.app_time_seconds ?? 0);
}
