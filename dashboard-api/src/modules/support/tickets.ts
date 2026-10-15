import { createHmac, timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { NextRequest } from "next/server";
import { z } from "zod";
import type { Locale } from "@/config/constants";
import { env } from "@/config/env";
import { queryOne, queryRows, withTransaction, type Queryable } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { created, ok } from "@/lib/response";
import { parseBody, parseQuery, publicRoute, route } from "@/middleware/route";
import { notifyMember } from "@/modules/notifications/notifications.service";
import { isUuid, likePattern, optionalQuery, queryWithDefault } from "@/utils/validation";

// Feedback & Support (dashboard): members' problems and questions from the app, one ticket each (FB-1048).
// (One-way feedback, with no reply, is modules/feedback.)
// The team reads them (newest activity first), replies (in the member's app inbox, by push and as an
// email copy: the notification records each), adds internal notes (never sent), and sets status,
// priority, category and who it's assigned to (every change logged). Members' screenshots are private
// files, shown through signed links (1 hour).

const permission = "feedback.manage";
export const STATUSES = ["new", "in_progress", "waiting_member", "resolved", "closed"] as const;
export const PRIORITIES = ["low", "normal", "high", "urgent"] as const;
export const CATEGORIES = ["bug", "payment", "account", "card", "offer", "partner", "suggestion", "complaint", "other"] as const;
const ticketNumber = (n: number) => `FB-${n}`;

// "Needs a reply": the latest message is the member's and it isn't resolved / closed
const NEEDS_REPLY = `(t.last_message_from = 'member' AND t.status NOT IN ('resolved', 'closed'))`;
// An admin hasn't opened it since the member last wrote
const UNREAD = `(t.last_message_from = 'member' AND (t.admin_seen_at IS NULL OR t.admin_seen_at < t.last_message_at))`;

// ---------------------------------------------------------------- signed links to members' screenshots

const LINK_SECONDS = 60 * 60;
const privateDir = () => path.resolve(env().PRIVATE_UPLOADS_DIR || path.join(process.cwd(), "..", "uploads-private"));
function privatePath(key: string) {
  if (!/^[a-z0-9][a-z0-9/_.-]{0,200}$/.test(key) || key.includes("..")) return null;
  const root = privateDir();
  const full = path.resolve(root, key);
  return full.startsWith(root + path.sep) ? full : null;
}
const signingKey = () => createHmac("sha256", env().JWT_SECRET).update("dashboard-support-links").digest();
const signature = (id: string, variant: string, expires: number) => createHmac("sha256", signingKey()).update(`${id}:${variant}:${expires}`).digest("hex");
function publicBase(req: NextRequest) {
  const proto = req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() || req.nextUrl.protocol.replace(":", "");
  const host = req.headers.get("x-forwarded-host") || req.headers.get("host") || req.nextUrl.host;
  return `${proto}://${host}`;
}
function signedUrl(req: NextRequest, id: string, variant: "original" | "preview") {
  const expires = Math.floor(Date.now() / 1000) + LINK_SECONDS;
  return `${publicBase(req)}/api/v1/support-files/${id}/${variant}?expires=${expires}&sig=${signature(id, variant, expires)}`;
}

// GET /api/v1/support-files/{id}/{original|preview}?expires=&sig=  (no sign-in: the signed link from a ticket is the permission, 1 hour)
export const serveFile = publicRoute<{ id: string; variant: string }>(async ({ req, params }) => {
  const id = String(params.id ?? "");
  const variant = String(params.variant ?? "");
  const expires = Number(req.nextUrl.searchParams.get("expires"));
  const given = Buffer.from(req.nextUrl.searchParams.get("sig") ?? "");
  const expected = Buffer.from(signature(id, variant, expires));
  const valid = isUuid(id) && ["original", "preview"].includes(variant) && Number.isFinite(expires) && given.length === expected.length && timingSafeEqual(given, expected);
  if (!valid) throw new AppError("LINK_INVALID", "This link isn't valid", 401);
  if (expires < Math.floor(Date.now() / 1000)) throw new AppError("LINK_EXPIRED", "This link has expired. Open the ticket again.", 401);
  const row = await queryOne<{ storage_key: string; preview_key: string }>(`SELECT storage_key, preview_key FROM feedback_attachments WHERE id = $1`, [id]);
  const file = row ? privatePath(variant === "original" ? row.storage_key : row.preview_key) : null;
  const body = file ? await readFile(file).catch(() => null) : null;
  if (!body) throw new AppError("FILE_NOT_FOUND", "This picture isn't available", 401);
  return new Response(new Uint8Array(body), {
    headers: { "Content-Type": "image/webp", "Cache-Control": `private, max-age=${Math.max(0, expires - Math.floor(Date.now() / 1000))}` },
  });
});

// ---------------------------------------------------------------- list and counts

const listQuery = z.object({
  // all | needsReply | unread | mine (assigned to me, needing a reply) | a status
  view: queryWithDefault(z.enum(["all", "needsReply", "unread", "mine", ...STATUSES]), "all"),
  category: optionalQuery(z.enum(CATEGORIES)),
  priority: optionalQuery(z.enum(PRIORITIES)),
  // an admin's id, "me" or "none"
  assigned: optionalQuery(z.string().trim().max(40)),
  search: optionalQuery(z.string().trim().max(100)),
  sort: queryWithDefault(z.enum(["activity", "created", "priority"]), "activity"),
  page: queryWithDefault(z.coerce.number().int().min(1), 1),
  pageSize: queryWithDefault(z.coerce.number().int().min(1).max(100), 20),
});

interface ListRow {
  id: string;
  number: number;
  subject: string;
  category: string;
  status: string;
  priority: string;
  member_id: string;
  member_name: string;
  member_email: string | null;
  assigned_id: string | null;
  assigned_name: string | null;
  last_message_at: Date;
  last_message_from: string;
  created_at: Date;
  preview: string | null;
  messages: number;
  attachments: number;
  unread: boolean;
  needs_reply: boolean;
}

const PRIORITY_ORDER = `CASE t.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END`;

async function list(q: z.infer<typeof listQuery>, adminId: string) {
  const values: unknown[] = [];
  const where: string[] = [];
  const add = (sql: string, v: unknown) => {
    values.push(v);
    where.push(sql.replaceAll("?", `$${values.length}`));
  };
  if (q.view === "needsReply") where.push(NEEDS_REPLY);
  else if (q.view === "unread") where.push(UNREAD);
  else if (q.view === "mine") add(`t.assigned_to = ? AND ${NEEDS_REPLY}`, adminId);
  else if (q.view !== "all") add("t.status = ?", q.view);
  if (q.category) add("t.category = ?", q.category);
  if (q.priority) add("t.priority = ?", q.priority);
  if (q.assigned === "none") where.push("t.assigned_to IS NULL");
  else if (q.assigned === "me") add("t.assigned_to = ?", adminId);
  else if (q.assigned && isUuid(q.assigned)) add("t.assigned_to = ?", q.assigned);
  if (q.search) {
    const number = q.search.replace(/^fb-?/i, "");
    values.push(likePattern(q.search));
    const like = `$${values.length}`;
    let byNumber = "";
    if (/^\d{1,9}$/.test(number)) {
      values.push(Number(number));
      byNumber = ` OR t.number = $${values.length}`;
    }
    where.push(`(t.subject ILIKE ${like} OR m.name ILIKE ${like} OR m.email ILIKE ${like} OR m.phone ILIKE ${like}${byNumber}
                 OR EXISTS (SELECT 1 FROM feedback_messages x WHERE x.ticket_id = t.id AND x.body ILIKE ${like}))`);
  }
  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const order = q.sort === "created" ? "t.created_at DESC" : q.sort === "priority" ? `${PRIORITY_ORDER}, t.last_message_at DESC` : "t.last_message_at DESC";
  const from = `feedback_tickets t JOIN members m ON m.id = t.member_id LEFT JOIN users u ON u.id = t.assigned_to`;
  const [rows, total] = await Promise.all([
    queryRows<ListRow>(
      `SELECT t.id, t.number, t.subject, t.category, t.status, t.priority, t.member_id, m.name AS member_name, m.email AS member_email,
              t.assigned_to AS assigned_id, u.name AS assigned_name, t.last_message_at, t.last_message_from, t.created_at,
              (SELECT left(x.body, 140) FROM feedback_messages x WHERE x.ticket_id = t.id AND NOT x.is_internal ORDER BY x.created_at DESC LIMIT 1) AS preview,
              (SELECT count(*)::int FROM feedback_messages x WHERE x.ticket_id = t.id AND NOT x.is_internal) AS messages,
              (SELECT count(*)::int FROM feedback_attachments a JOIN feedback_messages x ON x.id = a.message_id WHERE x.ticket_id = t.id) AS attachments,
              ${UNREAD} AS unread, ${NEEDS_REPLY} AS needs_reply
       FROM ${from} ${whereSql} ORDER BY ${order}, t.id LIMIT ${q.pageSize} OFFSET ${(q.page - 1) * q.pageSize}`,
      values,
    ),
    queryOne<{ n: number }>(`SELECT count(*)::int AS n FROM ${from} ${whereSql}`, values),
  ]);
  return {
    items: rows.map((r) => ({
      id: r.id,
      ticket: ticketNumber(r.number),
      subject: r.subject,
      preview: r.preview,
      category: r.category,
      status: r.status,
      priority: r.priority,
      member: { id: r.member_id, name: r.member_name, email: r.member_email },
      assignedTo: r.assigned_id ? { id: r.assigned_id, name: r.assigned_name ?? "" } : null,
      lastMessageAt: r.last_message_at.toISOString(),
      lastMessageFrom: r.last_message_from,
      createdAt: r.created_at.toISOString(),
      messages: r.messages,
      attachments: r.attachments,
      /** The member wrote since an admin last opened it */
      unread: r.unread,
      /** The latest message is the member's (and it's still open) */
      needsReply: r.needs_reply,
    })),
    total: total?.n ?? 0,
    page: q.page,
    pageSize: q.pageSize,
  };
}

async function stats(adminId: string) {
  const row = await queryOne<Record<string, number>>(
    `SELECT count(*)::int AS total,
            count(*) FILTER (WHERE t.status = 'new')::int AS new,
            count(*) FILTER (WHERE ${NEEDS_REPLY})::int AS needs_reply,
            count(*) FILTER (WHERE ${UNREAD})::int AS unread,
            count(*) FILTER (WHERE t.status = 'in_progress')::int AS in_progress,
            count(*) FILTER (WHERE t.status = 'waiting_member')::int AS waiting_member,
            count(*) FILTER (WHERE t.status = 'resolved')::int AS resolved,
            count(*) FILTER (WHERE t.status = 'closed')::int AS closed,
            count(*) FILTER (WHERE t.assigned_to = $1 AND ${NEEDS_REPLY})::int AS mine,
            count(*) FILTER (WHERE t.created_at >= CURRENT_DATE)::int AS today
     FROM feedback_tickets t`,
    [adminId],
  );
  return {
    total: row?.total ?? 0,
    new: row?.new ?? 0,
    /** Latest message from the member, still open: the badge */
    needsReply: row?.needs_reply ?? 0,
    unread: row?.unread ?? 0,
    inProgress: row?.in_progress ?? 0,
    waitingMember: row?.waiting_member ?? 0,
    resolved: row?.resolved ?? 0,
    closed: row?.closed ?? 0,
    /** Assigned to me and needing a reply */
    mine: row?.mine ?? 0,
    today: row?.today ?? 0,
  };
}

// ---------------------------------------------------------------- one ticket

async function detail(id: string, req: NextRequest, locale: Locale) {
  if (!isUuid(id)) throw notFound();
  const t = await queryOne<{
    id: string; number: number; subject: string; category: string; status: string; priority: string; assigned_to: string | null; assigned_name: string | null;
    last_message_at: Date; last_message_from: string; created_at: Date; resolved_at: Date | null; closed_at: Date | null;
    platform: string | null; app_version: string | null; device_model: string | null; os_version: string | null;
    member_id: string; member_name: string; member_email: string | null; member_phone: string | null; member_status: string; card_number: string | null;
    plan: string | null; card_en: string | null; card_ar: string | null; member_since: Date;
  }>(
    `SELECT t.id, t.number, t.subject, t.category, t.status, t.priority, t.assigned_to, u.name AS assigned_name, t.last_message_at, t.last_message_from,
            t.created_at, t.resolved_at, t.closed_at, t.platform, t.app_version, t.device_model, t.os_version,
            m.id AS member_id, m.name AS member_name, m.email AS member_email, m.phone AS member_phone, m.status AS member_status, m.card_number,
            m.plan, ct.name_en AS card_en, ct.name_ar AS card_ar, m.created_at AS member_since
     FROM feedback_tickets t JOIN members m ON m.id = t.member_id LEFT JOIN users u ON u.id = t.assigned_to LEFT JOIN card_types ct ON ct.key = m.plan
     WHERE t.id = $1`,
    [id],
  );
  if (!t) throw notFound();
  const [messages, files, activity, others] = await Promise.all([
    queryRows<{ id: string; sender: string; admin_name: string | null; body: string; is_internal: boolean; created_at: Date; push_status: string | null; email_status: string | null; read_at: Date | null }>(
      `SELECT x.id, x.sender, u.name AS admin_name, x.body, x.is_internal, x.created_at, n.push_status, n.email_status, n.read_at
       FROM feedback_messages x LEFT JOIN users u ON u.id = x.admin_id LEFT JOIN notifications n ON n.id = x.notification_id
       WHERE x.ticket_id = $1 ORDER BY x.created_at, x.id`,
      [id],
    ),
    queryRows<{ id: string; message_id: string; width: number; height: number }>(
      `SELECT a.id, a.message_id, a.width, a.height FROM feedback_attachments a JOIN feedback_messages x ON x.id = a.message_id WHERE x.ticket_id = $1 ORDER BY a.created_at`,
      [id],
    ),
    // Assignments show the admins' names
    queryRows<{ action: string; old_value: string | null; new_value: string | null; admin_name: string | null; created_at: Date }>(
      `SELECT a.action,
              CASE WHEN a.action = 'assigned' THEN uo.name ELSE a.old_value END AS old_value,
              CASE WHEN a.action = 'assigned' THEN un.name ELSE a.new_value END AS new_value,
              u.name AS admin_name, a.created_at
       FROM feedback_activity a LEFT JOIN users u ON u.id = a.admin_id
       LEFT JOIN users uo ON a.action = 'assigned' AND uo.id::text = a.old_value
       LEFT JOIN users un ON a.action = 'assigned' AND un.id::text = a.new_value
       WHERE a.ticket_id = $1 ORDER BY a.created_at DESC`,
      [id],
    ),
    queryRows<{ id: string; number: number; subject: string; status: string; created_at: Date }>(
      `SELECT id, number, subject, status, created_at FROM feedback_tickets WHERE member_id = $1 AND id <> $2 ORDER BY created_at DESC LIMIT 20`,
      [t.member_id, id],
    ),
  ]);
  // Opening it reads what the member wrote
  await queryOne(`UPDATE feedback_tickets SET admin_seen_at = now() WHERE id = $1`, [id]);
  return {
    id: t.id,
    ticket: ticketNumber(t.number),
    subject: t.subject,
    category: t.category,
    status: t.status,
    priority: t.priority,
    assignedTo: t.assigned_to ? { id: t.assigned_to, name: t.assigned_name ?? "" } : null,
    lastMessageAt: t.last_message_at.toISOString(),
    needsReply: t.last_message_from === "member" && !["resolved", "closed"].includes(t.status),
    createdAt: t.created_at.toISOString(),
    resolvedAt: t.resolved_at?.toISOString() ?? null,
    closedAt: t.closed_at?.toISOString() ?? null,
    /** The phone it was sent from */
    device: { platform: t.platform, appVersion: t.app_version, model: t.device_model, os: t.os_version },
    member: {
      id: t.member_id,
      name: t.member_name,
      email: t.member_email,
      phone: t.member_phone,
      status: t.member_status,
      cardNumber: t.card_number,
      cardType: t.plan ? { key: t.plan, name: (locale === "ar" ? t.card_ar || t.card_en : t.card_en) ?? t.plan } : null,
      memberSince: t.member_since.toISOString(),
    },
    /**
     * Oldest first. sender: member | admin | system; internal notes (admins only) have internal: true.
     * An admin reply's delivery: push (sent | failed | no_device…), email (sent | no_email | not_configured…), read in the app.
     */
    messages: messages.map((x) => ({
      id: x.id,
      sender: x.sender,
      adminName: x.admin_name,
      body: x.body,
      internal: x.is_internal,
      at: x.created_at.toISOString(),
      delivery: x.sender === "admin" && !x.is_internal ? { push: x.push_status, email: x.email_status, readAt: x.read_at?.toISOString() ?? null } : null,
      attachments: files
        .filter((f) => f.message_id === x.id)
        .map((f) => ({ id: f.id, url: signedUrl(req, f.id, "original"), previewUrl: signedUrl(req, f.id, "preview"), width: f.width, height: f.height })),
    })),
    /** Newest first: status / priority / category / assignment changes, and reopenings by the member */
    activity: activity.map((a) => ({ action: a.action, from: a.old_value, to: a.new_value, by: a.admin_name, at: a.created_at.toISOString() })),
    /** The member's other tickets */
    otherTickets: others.map((o) => ({ id: o.id, ticket: ticketNumber(o.number), subject: o.subject, status: o.status, createdAt: o.created_at.toISOString() })),
  };
}

const notFound = () => new AppError("FEEDBACK_NOT_FOUND", "This ticket wasn't found");

async function lockTicket(id: string, q: Queryable) {
  const t = isUuid(id)
    ? await queryOne<{ id: string; number: number; member_id: string; status: string; priority: string; category: string; assigned_to: string | null }>(
        `SELECT id, number, member_id, status, priority, category, assigned_to FROM feedback_tickets WHERE id = $1 FOR UPDATE`,
        [id],
        q,
      )
    : null;
  if (!t) throw notFound();
  return t;
}

const STATUS_TIMES = `resolved_at = CASE WHEN $2 = 'resolved' THEN COALESCE(resolved_at, now()) WHEN $2 IN ('closed') THEN resolved_at ELSE NULL END,
                      closed_at = CASE WHEN $2 = 'closed' THEN COALESCE(closed_at, now()) ELSE NULL END`;

// ---------------------------------------------------------------- reply, note, update

const replyBody = z.object({
  message: z.string().trim().min(1, "Write the reply").max(5000),
  // What the ticket becomes once replied (default: waiting for the member)
  status: z.enum(STATUSES).default("waiting_member"),
});

async function reply(id: string, body: z.infer<typeof replyBody>, adminId: string) {
  const { ticket, messageId } = await withTransaction(async (tx) => {
    const t = await lockTicket(id, tx);
    const m = await queryOne<{ id: string }>(`INSERT INTO feedback_messages (ticket_id, sender, admin_id, body) VALUES ($1, 'admin', $2, $3) RETURNING id`, [t.id, adminId, body.message], tx);
    await tx.query(
      `UPDATE feedback_tickets SET last_message_at = now(), last_message_from = 'admin', admin_seen_at = now(), status = $2, ${STATUS_TIMES},
              assigned_to = COALESCE(assigned_to, $3)
       WHERE id = $1`,
      [t.id, body.status, adminId],
    );
    if (body.status !== t.status) await logActivity(tx, t.id, adminId, "status", t.status, body.status);
    // Whoever answers first takes it, when nobody had it
    if (!t.assigned_to) await logActivity(tx, t.id, adminId, "assigned", null, adminId);
    return { ticket: t, messageId: m!.id };
  });
  // In the member's inbox, by push and as an email copy (the notification records each)
  const short = body.message.length > 400 ? `${body.message.slice(0, 397)}…` : body.message;
  const notificationId = await notifyMember(ticket.member_id, "support_reply", {
    titleEn: `Reply to your message ${ticketNumber(ticket.number)}`,
    titleAr: `رد على رسالتك ${ticketNumber(ticket.number)}`,
    bodyEn: short,
    bodyAr: short,
    data: { screen: "support", ticketId: ticket.id },
  });
  if (notificationId) await queryOne(`UPDATE feedback_messages SET notification_id = $2 WHERE id = $1`, [messageId, notificationId]);
}

async function logActivity(q: Queryable, ticketId: string, adminId: string, action: string, from: string | null, to: string | null) {
  await q.query(`INSERT INTO feedback_activity (ticket_id, admin_id, action, old_value, new_value) VALUES ($1, $2, $3, $4, $5)`, [ticketId, adminId, action, from, to]);
}

const noteBody = z.object({ message: z.string().trim().min(1, "Write the note").max(5000) });

const updateBody = z
  .object({
    status: z.enum(STATUSES),
    priority: z.enum(PRIORITIES),
    category: z.enum(CATEGORIES),
    // An admin's id, or null to unassign
    assignedTo: z.string().uuid().nullable(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, "Nothing to change");

async function update(id: string, body: z.infer<typeof updateBody>, adminId: string) {
  await withTransaction(async (tx) => {
    const t = await lockTicket(id, tx);
    if (body.assignedTo) {
      const ok = await queryOne(
        `SELECT 1 FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = $1 AND u.status = 'active'
           AND (r.key = 'super_admin' OR EXISTS (SELECT 1 FROM role_permissions rp WHERE rp.role_id = r.id AND rp.permission_key = 'feedback.manage'))`,
        [body.assignedTo],
        tx,
      );
      if (!ok) throw new AppError("VALIDATION_ERROR", "Assign it to an active admin who can answer support tickets");
    }
    if (body.status && body.status !== t.status) {
      await tx.query(`UPDATE feedback_tickets SET status = $2, ${STATUS_TIMES} WHERE id = $1`, [t.id, body.status]);
      await logActivity(tx, t.id, adminId, "status", t.status, body.status);
    }
    if (body.priority && body.priority !== t.priority) {
      await tx.query(`UPDATE feedback_tickets SET priority = $2 WHERE id = $1`, [t.id, body.priority]);
      await logActivity(tx, t.id, adminId, "priority", t.priority, body.priority);
    }
    if (body.category && body.category !== t.category) {
      await tx.query(`UPDATE feedback_tickets SET category = $2 WHERE id = $1`, [t.id, body.category]);
      await logActivity(tx, t.id, adminId, "category", t.category, body.category);
    }
    if (body.assignedTo !== undefined && body.assignedTo !== t.assigned_to) {
      await tx.query(`UPDATE feedback_tickets SET assigned_to = $2 WHERE id = $1`, [t.id, body.assignedTo]);
      await logActivity(tx, t.id, adminId, "assigned", t.assigned_to, body.assignedTo);
    }
  });
}

/** Admins a ticket can be assigned to: active, and allowed to answer support tickets. */
function assignees() {
  return queryRows<{ id: string; name: string; email: string }>(
    `SELECT u.id, u.name, u.email FROM users u JOIN roles r ON r.id = u.role_id
     WHERE u.status = 'active' AND (r.key = 'super_admin' OR EXISTS (SELECT 1 FROM role_permissions rp WHERE rp.role_id = r.id AND rp.permission_key = 'feedback.manage'))
     ORDER BY lower(u.name)`,
  );
}

// ---------------------------------------------------------------- routes

// GET /api/v1/support/tickets?view=all|needsReply|unread|mine|new|in_progress|waiting_member|resolved|closed&category&priority&assigned=me|none|<id>&search&sort=activity|created|priority&page&pageSize
export const listRoute = route(async ({ req, user }) => ok(await list(parseQuery(req, listQuery), user.id)), { permission });
// GET /api/v1/support/tickets/stats -> { total, new, needsReply, unread, inProgress, waitingMember, resolved, closed, mine, today }
export const statsRoute = route(async ({ user }) => ok(await stats(user.id)), { permission });
// GET /api/v1/support/tickets/assignees -> { items: [{ id, name, email }] }
export const assigneesRoute = route(async () => ok({ items: await assignees() }), { permission });
// GET /api/v1/support/tickets/:id -> the ticket, member, messages (with notes and delivery), activity, the member's other tickets (marks it read)
export const detailRoute = route<{ id: string }>(async ({ req, params, locale }) => ok(await detail(params.id, req, locale)), { permission });
// PATCH /api/v1/support/tickets/:id { status?, priority?, category?, assignedTo? } -> the ticket
export const updateRoute = route<{ id: string }>(
  async ({ req, params, user, locale }) => {
    await update(params.id, await parseBody(req, updateBody), user.id);
    return ok(await detail(params.id, req, locale));
  },
  { permission },
);
// POST /api/v1/support/tickets/:id/replies { message, status? (default waiting_member) } -> 201 the ticket
// To the member: in the app's inbox, by push and as an email copy.
export const replyRoute = route<{ id: string }>(
  async ({ req, params, user, locale }) => {
    await reply(params.id, await parseBody(req, replyBody), user.id);
    return created(await detail(params.id, req, locale));
  },
  { permission },
);
// POST /api/v1/support/tickets/:id/notes { message } -> 201 the ticket   (internal: never sent to the member)
export const noteRoute = route<{ id: string }>(
  async ({ req, params, user, locale }) => {
    const body = await parseBody(req, noteBody);
    await withTransaction(async (tx) => {
      const t = await lockTicket(params.id, tx);
      await tx.query(`INSERT INTO feedback_messages (ticket_id, sender, admin_id, body, is_internal) VALUES ($1, 'admin', $2, $3, true)`, [t.id, user.id, body.message]);
    });
    return created(await detail(params.id, req, locale));
  },
  { permission },
);
