import { z } from "zod";
import { env } from "@/config/env";
import { queryOne, queryRows, withTransaction } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { ok } from "@/lib/response";
import { parseBody, route } from "@/middleware/route";
import { isUuid } from "@/utils/validation";
import { mediaUrl } from "@/lib/storage";

// Each member's own QR (printed on the physical card, shown in the app). Replacing it (lost card)
// stops the old one working; the old one is kept, marked replaced.

const replaceBody = z.object({ reason: z.string().trim().min(3, "Write why it's replaced").max(300) });

const qrText = (token: string) => `${env().MEMBER_QR_BASE_URL.replace(/\/?$/, "/")}${token}`;

type Row = { id: string; token: string; status: string; issued_at: Date; replaced_at: Date | null; replace_reason: string | null; replaced_by_name: string | null; scans: number };

async function view(memberId: string) {
  const member = isUuid(memberId) ? await queryOne<{ id: string }>(`SELECT id FROM members WHERE id = $1`, [memberId]) : null;
  if (!member) throw new AppError("MEMBER_NOT_FOUND", "Member not found");
  const rows = await queryRows<Row>(
    `SELECT q.id, q.token, q.status, q.issued_at, q.replaced_at, q.replace_reason, u.name AS replaced_by_name,
            (SELECT count(*)::int FROM qr_scans s WHERE s.member_qr_id = q.id) AS scans
     FROM member_qr_codes q LEFT JOIN users u ON u.id = q.replaced_by WHERE q.member_id = $1 ORDER BY q.issued_at DESC`,
    [memberId],
  );
  const active = rows.find((r) => r.status === "active");
  // The member's own photo (added in the app), for printing on the card
  const photo = await queryOne<{ variants: Record<string, { key: string }> }>(
    `SELECT variants FROM attachments WHERE owner_type = 'member' AND owner_id = $1 AND purpose = 'photo' AND status = 'active' LIMIT 1`,
    [memberId],
  );
  const photoKey = photo?.variants.large?.key ?? photo?.variants.medium?.key;
  return {
    /** The member's photo (largest size) to print on the card; null when they haven't added one in the app */
    photo: photoKey ? mediaUrl(photoKey) : null,
    /** What to print as the QR on the card (and what the app shows) */
    qr: active ? qrText(active.token) : null,
    issuedAt: active?.issued_at.toISOString() ?? null,
    scans: active?.scans ?? 0,
    /** Earlier QRs (replaced), the latest first */
    replaced: rows
      .filter((r) => r.status === "replaced")
      .map((r) => ({ issuedAt: r.issued_at.toISOString(), replacedAt: r.replaced_at?.toISOString() ?? null, reason: r.replace_reason, replacedBy: r.replaced_by_name, scans: r.scans })),
  };
}

// GET /api/v1/members/:id/qr -> { qr, issuedAt, scans, replaced }
export const get = route<{ id: string }>(async ({ params }) => ok(await view(params.id)), { permission: "members.view" });

// POST /api/v1/members/:id/qr/replace { reason } -> a new QR (print a new card); the old one stops working
export const replace = route<{ id: string }>(async ({ req, params, user }) => {
  const { reason } = await parseBody(req, replaceBody);
  await view(params.id);
  await withTransaction(async (tx) => {
    await tx.query(
      `UPDATE member_qr_codes SET status = 'replaced', replaced_at = now(), replaced_by = $2, replace_reason = $3 WHERE member_id = $1 AND status = 'active'`,
      [params.id, user.id, reason],
    );
    await tx.query(`INSERT INTO member_qr_codes (member_id) VALUES ($1)`, [params.id]);
  });
  return ok(await view(params.id));
}, { permission: "members.manage" });
