import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import type { NextRequest } from "next/server";
import { z } from "zod";
import type { Locale } from "@/config/constants";
import { env } from "@/config/env";
import { queryOne, queryRows, withTransaction, type Queryable } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { sendMail } from "@/lib/mailer";
import { hitRateLimit } from "@/lib/rate-limit";
import { created, ok } from "@/lib/response";
import { parseBody, parseQuery, publicRoute, route } from "@/middleware/route";
import { pageQuery } from "@/modules/offers/offers.validation";
import { ticketReceivedEmail } from "./tickets.emails";

// Support tickets (Help & Support -> Contact Support in the app): a member writes about a problem or a
// question; each is a ticket (FB-1048) that the support team answers in the dashboard. Follow-ups stay on
// the same ticket; a new issue is a new ticket. Replies come back here (and as a notification + email).
// Screenshots are private files, uploaded first (POST /support/attachments) and then sent with a
// message (attachmentIds), and shown through short-lived signed links (1 hour).

export const CATEGORIES = ["bug", "payment", "account", "card", "offer", "partner", "suggestion", "complaint", "other"] as const;
type Category = (typeof CATEGORIES)[number];
const CATEGORY_NAMES: Record<Category, Record<Locale, string>> = {
  bug: { en: "Something isn't working", ar: "شيء لا يعمل" },
  payment: { en: "Payment", ar: "الدفع" },
  account: { en: "My account / signing in", ar: "حسابي / تسجيل الدخول" },
  card: { en: "My card / membership", ar: "بطاقتي / العضوية" },
  offer: { en: "An offer", ar: "عرض" },
  partner: { en: "A partner or branch", ar: "شريك أو فرع" },
  suggestion: { en: "Suggestion", ar: "اقتراح" },
  complaint: { en: "Complaint", ar: "شكوى" },
  other: { en: "Something else", ar: "شيء آخر" },
};
// The status as the member sees it
const STATUS_NAMES: Record<string, Record<Locale, string>> = {
  new: { en: "Sent", ar: "أُرسلت" },
  in_progress: { en: "We're on it", ar: "قيد المعالجة" },
  waiting_member: { en: "Waiting for your reply", ar: "بانتظار ردك" },
  resolved: { en: "Resolved", ar: "تم الحل" },
  closed: { en: "Closed", ar: "مغلقة" },
};

const MAX_ATTACHMENTS = 3;
const MAX_BYTES = 10 * 1024 * 1024;
const MAX_PIXELS = 50_000_000;
const ACCEPTED = new Set(["jpeg", "png", "webp", "heif", "avif"]);
const LINK_SECONDS = 60 * 60;

const ticketNumber = (n: number) => `FB-${n}`;

// ---------------------------------------------------------------- private files and signed links

const privateDir = () => path.resolve(env().PRIVATE_UPLOADS_DIR || path.join(process.cwd(), "..", "uploads-private"));
function privatePath(key: string) {
  if (!/^[a-z0-9][a-z0-9/_.-]{0,200}$/.test(key) || key.includes("..")) return null;
  const root = privateDir();
  const full = path.resolve(root, key);
  return full.startsWith(root + path.sep) ? full : null;
}
const signingKey = () => createHmac("sha256", env().JWT_SECRET).update("support-file-links").digest();
const signature = (id: string, variant: string, expires: number) => createHmac("sha256", signingKey()).update(`${id}:${variant}:${expires}`).digest("hex");
function publicBase(req: NextRequest) {
  if (env().PUBLIC_API_URL) return env().PUBLIC_API_URL!.replace(/\/$/, "");
  const proto = req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() || req.nextUrl.protocol.replace(":", "");
  const host = req.headers.get("x-forwarded-host") || req.headers.get("host") || req.nextUrl.host;
  return `${proto}://${host}`;
}
function signedUrl(req: NextRequest, id: string, variant: "original" | "preview") {
  const expires = Math.floor(Date.now() / 1000) + LINK_SECONDS;
  return `${publicBase(req)}/api/v1/support-files/${id}/${variant}?expires=${expires}&sig=${signature(id, variant, expires)}`;
}

// GET /api/v1/support-files/{id}/{original|preview}?expires=&sig=  (no sign-in: the link is the permission, 1 hour)
export const serveFile = publicRoute(
  async ({ req, params }) => {
    const id = String(params.id ?? "");
    const variant = String(params.variant ?? "");
    const expires = Number(req.nextUrl.searchParams.get("expires"));
    const given = Buffer.from(req.nextUrl.searchParams.get("sig") ?? "");
    const expected = Buffer.from(signature(id, variant, expires));
    const valid = ["original", "preview"].includes(variant) && Number.isFinite(expires) && given.length === expected.length && timingSafeEqual(given, expected);
    if (!valid) throw new AppError("LINK_INVALID", "This link isn't valid", 401);
    if (expires < Math.floor(Date.now() / 1000)) throw new AppError("LINK_EXPIRED", "This link has expired. Open the message again.", 401);
    const row = z.string().uuid().safeParse(id).success
      ? await queryOne<{ storage_key: string; preview_key: string }>(`SELECT storage_key, preview_key FROM feedback_attachments WHERE id = $1`, [id])
      : null;
    const file = row ? privatePath(variant === "original" ? row.storage_key : row.preview_key) : null;
    const body = file ? await readFile(file).catch(() => null) : null;
    if (!body) throw new AppError("FILE_NOT_FOUND", "This picture isn't available", 401);
    return new Response(new Uint8Array(body), {
      headers: { "Content-Type": "image/webp", "Cache-Control": `private, max-age=${Math.max(0, expires - Math.floor(Date.now() / 1000))}` },
    });
  },
  { skipVersionCheck: true },
);

// Switched off (SUPPORT_TICKETS_ENABLED not "true"): each endpoint answers like an unknown address
const switchedOff = publicRoute(
  async () => {
    throw new AppError("ROUTE_NOT_FOUND", "No such endpoint");
  },
  { skipVersionCheck: true },
);
export function whenEnabled<C>(handler: (req: NextRequest, context: C) => Promise<Response>) {
  return (req: NextRequest, context: C) => (env().SUPPORT_TICKETS_ENABLED ? handler(req, context) : switchedOff(req, context as never));
}

// ---------------------------------------------------------------- attachments

// POST /api/v1/support/attachments  (signed in, multipart: file) -> 201 { attachmentId, url, previewUrl, width, height }
// A screenshot or photo (JPG, PNG, HEIC, WebP, up to 10 MB), kept private; send its id with a message.
export const uploadAttachment = route(async ({ req, member }) => {
  if (hitRateLimit(`support-file:${member.id}`, 30, 60 * 60_000)) throw new AppError("TOO_MANY_ATTEMPTS", "Too many uploads. Please try again later.");
  const form = await req.formData().catch(() => {
    throw new AppError("VALIDATION_ERROR", 'Send multipart/form-data with the picture in "file"');
  });
  const file = form.get("file");
  if (!file || typeof file === "string" || file.size === 0) throw new AppError("VALIDATION_ERROR", 'Send the picture in the field "file"');
  if (file.size > MAX_BYTES) throw new AppError("FILE_TOO_LARGE", "The picture must be under 10 MB");
  const input = Buffer.from(await file.arrayBuffer());
  const notPicture = () => new AppError("FILE_NOT_IMAGE", "This file isn't a picture we can use. Send a JPG, PNG or HEIC.");
  const meta = await sharp(input, { limitInputPixels: MAX_PIXELS }).metadata().catch(() => {
    throw notPicture();
  });
  if (!meta.format || !ACCEPTED.has(meta.format)) throw notPicture();

  const id = randomUUID();
  const now = new Date();
  const base = `support/${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, "0")}/${id}`;
  const keys: Record<string, { key: string; width: number; height: number }> = {};
  for (const [name, max, quality] of [
    ["original", 2400, 88],
    ["preview", 600, 75],
  ] as const) {
    // Turned the right way up; location and other metadata stripped
    const { data, info } = await sharp(input, { limitInputPixels: MAX_PIXELS, animated: false })
      .rotate()
      .resize({ width: max, height: max, fit: "inside", withoutEnlargement: true })
      .webp({ quality })
      .toBuffer({ resolveWithObject: true });
    const key = `${base}-${name}.webp`;
    const full = privatePath(key)!;
    await mkdir(path.dirname(full), { recursive: true });
    await writeFile(full, data);
    keys[name] = { key, width: info.width, height: info.height };
  }
  await queryOne(
    `INSERT INTO feedback_attachments (id, member_id, storage_key, preview_key, width, height, size_bytes) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [id, member.id, keys.original.key, keys.preview.key, keys.original.width, keys.original.height, input.length],
  );
  return created({ attachmentId: id, url: signedUrl(req, id, "original"), previewUrl: signedUrl(req, id, "preview"), width: keys.original.width, height: keys.original.height });
});

/** Attaches the member's uploaded, not yet sent pictures to a message (refuses anyone else's). */
async function attach(memberId: string, messageId: string, ids: string[], q: Queryable) {
  if (ids.length === 0) return;
  const rows = await q.query(
    `UPDATE feedback_attachments SET message_id = $3 WHERE id = ANY($2::uuid[]) AND member_id = $1 AND message_id IS NULL RETURNING id`,
    [memberId, ids, messageId],
  );
  if ((rows.rowCount ?? 0) !== new Set(ids).size) throw new AppError("ATTACHMENT_NOT_FOUND", "A picture wasn't found. Upload it again.");
}

// ---------------------------------------------------------------- tickets

const message = z.string().trim().min(1, "Write your message").max(5000, "The message is too long (5,000 characters at most)");
const attachmentIds = z.array(z.string().uuid()).max(MAX_ATTACHMENTS, `Up to ${MAX_ATTACHMENTS} pictures per message`).default([]);
const createBody = z.object({
  category: z.enum(CATEGORIES, { errorMap: () => ({ message: "Choose what it's about" }) }),
  subject: z.string().trim().min(3, "Add a short subject").max(150),
  message,
  attachmentIds,
});
const replyBody = z.object({ message, attachmentIds });

interface TicketRow {
  id: string;
  number: number;
  category: Category;
  subject: string;
  status: string;
  created_at: Date;
  last_message_at: Date;
  last_message_from: string;
  member_seen_at: Date | null;
  preview: string | null;
}

const presentTicket = (t: TicketRow, locale: Locale) => ({
  id: t.id,
  /** e.g. "FB-1048": the reference to quote */
  ticket: ticketNumber(t.number),
  subject: t.subject,
  category: { key: t.category, name: CATEGORY_NAMES[t.category][locale] },
  /** new | in_progress | waiting_member | resolved | closed, and how to show it */
  status: t.status,
  statusName: STATUS_NAMES[t.status][locale],
  /** A reply from the team the member hasn't opened yet */
  unread: t.last_message_from === "admin" && (!t.member_seen_at || t.member_seen_at < t.last_message_at),
  /** The latest message (start of it) */
  lastMessage: t.preview,
  lastMessageAt: t.last_message_at.toISOString(),
  createdAt: t.created_at.toISOString(),
  /** Closed tickets take no more messages: send a new one */
  canReply: t.status !== "closed",
});

const TICKET_SELECT = `
  SELECT t.id, t.number, t.category, t.subject, t.status, t.created_at, t.last_message_at, t.last_message_from, t.member_seen_at,
         (SELECT left(m.body, 160) FROM feedback_messages m WHERE m.ticket_id = t.id AND NOT m.is_internal ORDER BY m.created_at DESC LIMIT 1) AS preview
  FROM feedback_tickets t`;

async function ticketDetail(memberId: string, id: string, req: NextRequest, locale: Locale) {
  const t = z.string().uuid().safeParse(id).success ? await queryOne<TicketRow>(`${TICKET_SELECT} WHERE t.id = $1 AND t.member_id = $2`, [id, memberId]) : null;
  if (!t) throw new AppError("FEEDBACK_NOT_FOUND", "This message wasn't found");
  const [messages, files] = await Promise.all([
    queryRows<{ id: string; sender: string; body: string; created_at: Date }>(
      `SELECT id, sender, body, created_at FROM feedback_messages WHERE ticket_id = $1 AND NOT is_internal ORDER BY created_at, id`,
      [t.id],
    ),
    queryRows<{ id: string; message_id: string; width: number; height: number }>(
      `SELECT a.id, a.message_id, a.width, a.height FROM feedback_attachments a JOIN feedback_messages m ON m.id = a.message_id
       WHERE m.ticket_id = $1 AND NOT m.is_internal ORDER BY a.created_at`,
      [t.id],
    ),
  ]);
  // Opening it reads the team's replies
  await queryOne(`UPDATE feedback_tickets SET member_seen_at = now() WHERE id = $1`, [t.id]);
  return {
    ...presentTicket({ ...t, member_seen_at: new Date() }, locale),
    /** Oldest first: the member's messages, the team's replies (sender "team") and system lines */
    messages: messages.map((m) => ({
      id: m.id,
      sender: m.sender === "admin" ? "team" : m.sender,
      body: m.body,
      at: m.created_at.toISOString(),
      attachments: files
        .filter((f) => f.message_id === m.id)
        .map((f) => ({ id: f.id, url: signedUrl(req, f.id, "original"), previewUrl: signedUrl(req, f.id, "preview"), width: f.width, height: f.height })),
    })),
  };
}

async function sendReceivedEmail(memberId: string, ticket: number, subject: string, category: Category) {
  try {
    const info = await queryOne<{ email: string | null; name: string; support_email: string | null }>(
      `SELECT m.email, m.name, (SELECT email FROM support_contact WHERE id = 1) AS support_email FROM members m WHERE m.id = $1`,
      [memberId],
    );
    if (!info?.email) return;
    await sendMail(
      ticketReceivedEmail({ to: info.email, name: info.name, ticket: ticketNumber(ticket), subject, category: CATEGORY_NAMES[category], supportEmail: info.support_email || "hello@tamelite.com" }),
    );
  } catch (error) {
    console.error("[support] the received email wasn't sent:", (error as Error).message);
  }
}

// GET /api/v1/support/categories  (signed in) -> { items: [{ key, name }] }   what a message can be about
export const categories = route(async ({ locale }) => ok({ items: CATEGORIES.map((key) => ({ key, name: CATEGORY_NAMES[key][locale] })) }), {
  empty: { items: [] },
});

// POST /api/v1/support/tickets  (signed in) { category, subject, message, attachmentIds? } -> 201 the ticket with its messages
// A new issue: a new ticket. An acknowledgement email goes to the member's email (when they have one).
export const create = route(async ({ req, member, locale, client }) => {
  if (hitRateLimit(`support-new:${member.id}`, 10, 24 * 60 * 60_000)) {
    throw new AppError("TOO_MANY_ATTEMPTS", "You've sent several messages today. Please add to an existing one or try again tomorrow.");
  }
  const body = await parseBody(req, createBody);
  // The phone it came from: its OS (this device) and model (the latest sign-in)
  const info = await queryOne<{ device_model: string | null; os_version: string | null }>(
    `SELECT (SELECT s.device_model FROM member_sign_ins s WHERE s.member_id = $1 AND s.success ORDER BY s.created_at DESC LIMIT 1) AS device_model,
            (SELECT d.os_version FROM member_devices d WHERE d.member_id = $1 AND d.device_id = $2 ORDER BY d.last_seen_at DESC LIMIT 1) AS os_version`,
    [member.id, client.deviceId],
  ).catch(() => null);
  const ticket = await withTransaction(async (tx) => {
    const t = await queryOne<{ id: string; number: number }>(
      `INSERT INTO feedback_tickets (member_id, category, subject, platform, app_version, device_model, os_version)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id, number`,
      [member.id, body.category, body.subject, client.platform, client.appVersion, info?.device_model ?? null, info?.os_version ?? null],
      tx,
    );
    const m = await queryOne<{ id: string }>(`INSERT INTO feedback_messages (ticket_id, sender, body) VALUES ($1, 'member', $2) RETURNING id`, [t!.id, body.message], tx);
    await attach(member.id, m!.id, body.attachmentIds, tx);
    return t!;
  });
  void sendReceivedEmail(member.id, ticket.number, body.subject, body.category);
  return created(await ticketDetail(member.id, ticket.id, req, locale));
});

// GET /api/v1/support/tickets?page=&pageSize=  (signed in) -> { items, total, page, pageSize, hasMore, unread }: latest activity first
export const mine = route(
  async ({ req, member, locale }) => {
    const q = parseQuery(req, pageQuery);
    const [rows, totals] = await Promise.all([
      queryRows<TicketRow>(`${TICKET_SELECT} WHERE t.member_id = $1 ORDER BY t.last_message_at DESC, t.id LIMIT $2 OFFSET $3`, [member.id, q.pageSize, (q.page - 1) * q.pageSize]),
      queryOne<{ total: number; unread: number }>(
        `SELECT count(*)::int AS total,
                count(*) FILTER (WHERE last_message_from = 'admin' AND (member_seen_at IS NULL OR member_seen_at < last_message_at))::int AS unread
         FROM feedback_tickets WHERE member_id = $1`,
        [member.id],
      ),
    ]);
    const total = totals?.total ?? 0;
    return ok({
      items: rows.map((r) => presentTicket(r, locale)),
      total,
      page: q.page,
      pageSize: q.pageSize,
      hasMore: q.page * q.pageSize < total,
      /** Tickets with a reply not opened yet (a badge on "My messages") */
      unread: totals?.unread ?? 0,
    });
  },
  { empty: { items: [], total: 0, page: 1, pageSize: 10, hasMore: false, unread: 0 } },
);

// GET /api/v1/support/tickets/{id}  (signed in) -> the ticket and its messages (marks the team's replies read)
export const one = route<{ id: string }>(async ({ req, params, member, locale }) => ok(await ticketDetail(member.id, params.id, req, locale)));

// POST /api/v1/support/tickets/{id}/messages  (signed in) { message, attachmentIds? } -> 201 the ticket with its messages
// A follow-up on the same issue. Writing on a resolved ticket opens it again; a closed one takes no more.
export const reply = route<{ id: string }>(async ({ req, params, member, locale }) => {
  if (hitRateLimit(`support-msg:${member.id}`, 60, 60 * 60_000)) throw new AppError("TOO_MANY_ATTEMPTS", "Too many messages. Please wait a little.");
  const body = await parseBody(req, replyBody);
  const id = params.id;
  await withTransaction(async (tx) => {
    const t = z.string().uuid().safeParse(id).success
      ? await queryOne<{ id: string; status: string }>(`SELECT id, status FROM feedback_tickets WHERE id = $1 AND member_id = $2 FOR UPDATE`, [id, member.id], tx)
      : null;
    if (!t) throw new AppError("FEEDBACK_NOT_FOUND", "This message wasn't found");
    if (t.status === "closed") throw new AppError("FEEDBACK_CLOSED", "This conversation is closed. Please send a new message.");
    const m = await queryOne<{ id: string }>(`INSERT INTO feedback_messages (ticket_id, sender, body) VALUES ($1, 'member', $2) RETURNING id`, [t.id, body.message], tx);
    await attach(member.id, m!.id, body.attachmentIds, tx);
    // The member answered (waiting) or came back (resolved): it's with the team again
    const next = t.status === "waiting_member" || t.status === "resolved" ? "in_progress" : t.status;
    await tx.query(
      `UPDATE feedback_tickets SET last_message_at = now(), last_message_from = 'member', member_seen_at = now(), status = $2,
              resolved_at = CASE WHEN $2 = 'resolved' THEN resolved_at END
       WHERE id = $1`,
      [t.id, next],
    );
    if (t.status === "resolved") {
      await tx.query(`INSERT INTO feedback_activity (ticket_id, action, old_value, new_value) VALUES ($1, 'reopened', 'resolved', 'in_progress')`, [t.id]);
    }
  });
  return created(await ticketDetail(member.id, id, req, locale));
});
