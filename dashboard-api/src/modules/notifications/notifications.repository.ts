import { db, queryOne, queryRows, type Queryable } from "@/lib/db";
import type { BroadcastRow, NotificationContent, NotificationKind } from "./notifications.types";
import type { AudienceQuery, SendBroadcastBody } from "./notifications.validation";

// Suspended and deactivated members don't receive notifications
const CAN_RECEIVE = `m.status NOT IN ('suspended', 'deactivated', 'deleted')`;

function audienceWhere(a: Pick<AudienceQuery, "audience" | "cardType" | "memberId">, values: unknown[]) {
  const where = [CAN_RECEIVE];
  if (a.audience === "card_type") {
    values.push(a.cardType);
    where.push(`m.plan = $${values.length}`);
  }
  if (a.audience === "member") {
    values.push(a.memberId);
    where.push(`m.id = $${values.length}`);
  }
  return where.join(" AND ");
}

export async function countAudience(a: AudienceQuery) {
  const values: unknown[] = [];
  const row = await queryOne<{ n: number }>(`SELECT count(*)::int AS n FROM members m WHERE ${audienceWhere(a, values)}`, values);
  return row?.n ?? 0;
}

export function findMemberForAudience(id: string) {
  return queryOne<{ id: string; status: string }>(`SELECT id, status FROM members WHERE id = $1`, [id]);
}

/** One member's notification. With a dedupe key it is created once; returns null if it already existed. */
export async function insertNotification(
  input: { memberId: string; kind: NotificationKind; content: NotificationContent; dedupeKey?: string | null },
  q: Queryable = db,
) {
  const c = input.content;
  const row = await queryOne<{ id: string }>(
    `INSERT INTO notifications (member_id, kind, title_en, title_ar, body_en, body_ar, data, dedupe_key)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     ON CONFLICT (member_id, dedupe_key) DO NOTHING
     RETURNING id`,
    [input.memberId, input.kind, c.titleEn, c.titleAr, c.bodyEn, c.bodyAr, JSON.stringify(c.data ?? {}), input.dedupeKey ?? null],
    q,
  );
  return row?.id ?? null;
}

export async function insertBroadcast(input: SendBroadcastBody, sentBy: string, q: Queryable) {
  const row = await queryOne<{ id: string }>(
    `INSERT INTO notification_broadcasts (title_en, title_ar, body_en, body_ar, audience, audience_card_type, audience_member_id, sent_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
    [
      input.titleEn,
      input.titleAr,
      input.bodyEn,
      input.bodyAr,
      input.audience,
      input.audience === "card_type" ? input.cardType : null,
      input.audience === "member" ? input.memberId : null,
      sentBy,
    ],
    q,
  );
  return row!.id;
}

/** Creates the broadcast's notification for every member in its audience; returns their ids. */
export async function insertBroadcastNotifications(broadcastId: string, input: SendBroadcastBody, q: Queryable) {
  const values: unknown[] = [broadcastId, input.titleEn, input.titleAr, input.bodyEn, input.bodyAr];
  const rows = await queryRows<{ id: string }>(
    `INSERT INTO notifications (member_id, kind, title_en, title_ar, body_en, body_ar, data, broadcast_id)
     SELECT m.id, 'admin_message', $2, $3, $4, $5, jsonb_build_object('screen', 'notifications'), $1
     FROM members m WHERE ${audienceWhere(input, values)}
     RETURNING id`,
    values,
    q,
  );
  await q.query(`UPDATE notification_broadcasts SET recipients = $2 WHERE id = $1`, [broadcastId, rows.length]);
  return rows.map((r) => r.id);
}

export interface DeliveryTarget {
  notification_id: string;
  device_row_id: string | null;
  fcm_token: string | null;
  locale: "en" | "ar" | null;
  kind: string;
  title_en: string;
  title_ar: string;
  body_en: string;
  body_ar: string;
  data: Record<string, string>;
}

/** Each notification with each active device of its member (one row with nulls when there is none). */
export function findDeliveryTargets(notificationIds: string[]) {
  return queryRows<DeliveryTarget>(
    `SELECT n.id AS notification_id, d.id AS device_row_id, d.fcm_token, d.locale,
            n.kind, n.title_en, n.title_ar, n.body_en, n.body_ar, n.data
     FROM notifications n
     JOIN members m ON m.id = n.member_id
     LEFT JOIN member_devices d ON d.member_id = n.member_id AND d.is_active AND d.fcm_token IS NOT NULL
       AND ${CAN_RECEIVE}
     WHERE n.id = ANY($1::uuid[])`,
    [notificationIds],
  );
}

export async function setPushResult(id: string, result: { status: string; sent: number; failed: number }) {
  await db.query(`UPDATE notifications SET push_status = $2, push_sent = $3, push_failed = $4 WHERE id = $1`, [
    id,
    result.status,
    result.sent,
    result.failed,
  ]);
}

/** Firebase said the token is dead (app uninstalled): stop sending to that device. */
export async function markDeviceTokenInvalid(deviceRowId: string) {
  await db.query(
    `UPDATE member_devices SET is_active = false, inactive_reason = 'token_invalid', inactive_at = now() WHERE id = $1 AND is_active`,
    [deviceRowId],
  );
}

export async function finishBroadcast(id: string, s: { pushed: number; failed: number; noDevice: number }) {
  await db.query(
    `UPDATE notification_broadcasts SET status = 'done', pushed = $2, push_failed = $3, no_device = $4, finished_at = now() WHERE id = $1`,
    [id, s.pushed, s.failed, s.noDevice],
  );
}

const BROADCAST_SELECT = `
  SELECT b.*, ct.name_en AS card_type_name_en, ct.name_ar AS card_type_name_ar,
         m.name AS member_name, m.email AS member_email, u.name AS sent_by_name
  FROM notification_broadcasts b
  LEFT JOIN card_types ct ON ct.key = b.audience_card_type
  LEFT JOIN members m ON m.id = b.audience_member_id
  LEFT JOIN users u ON u.id = b.sent_by`;

export async function listBroadcasts(page: number, pageSize: number) {
  const total = await queryOne<{ n: number }>(`SELECT count(*)::int AS n FROM notification_broadcasts`);
  const rows = await queryRows<BroadcastRow>(`${BROADCAST_SELECT} ORDER BY b.created_at DESC, b.id LIMIT $1 OFFSET $2`, [
    pageSize,
    (page - 1) * pageSize,
  ]);
  return { rows, total: total?.n ?? 0 };
}

export function findBroadcast(id: string) {
  return queryOne<BroadcastRow>(`${BROADCAST_SELECT} WHERE b.id = $1`, [id]);
}
