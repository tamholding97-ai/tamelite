import { z } from "zod";
import type { Locale } from "@/config/constants";
import { queryOne, queryRows } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { sendMail } from "@/lib/mailer";
import { hitRateLimit } from "@/lib/rate-limit";
import { ok, created } from "@/lib/response";
import { pageOf } from "@/lib/list-options";
import { parseBody, parseQuery, route } from "@/middleware/route";
import { pageQuery } from "@/modules/offers/offers.validation";
import { accessView, loadTree } from "@/modules/categories/categories.service";
import { applicationReceivedEmail } from "./partner-applications.emails";

// "Apply to Become a Partner": a member sends their business; the super admin approves or rejects
// it in the dashboard (Partner Applications) and the member gets a notification with the decision.

const blankToNull = (v: unknown) => (typeof v === "string" && v.trim() === "" ? null : v);

const applicationBody = z.object({
  businessName: z.string().trim().min(2, "Enter the business name").max(120),
  categoryId: z.string().uuid("Choose a category"),
  locationsCount: z.coerce.number().int().min(1, "At least 1 location").max(1000),
  contactName: z.string().trim().min(2, "Enter the contact person").max(100),
  phone: z.string().trim().regex(/^\+?[\d\s()-]{7,20}$/, "Enter a valid phone number"),
  email: z.string().trim().toLowerCase().email("Enter a valid email").max(254),
  website: z.preprocess(blankToNull, z.string().trim().max(300).nullable().default(null)),
  about: z.preprocess((v) => (v === null || v === undefined ? "" : v), z.string().trim().max(2000)),
});

/** The main categories to choose from (active ones). */
/** Every active main category, empty ones too: a new business may be the first in its category. */
async function categoryChoices(memberId: string, locale: Locale) {
  const [access, tree] = await Promise.all([accessView(memberId, locale), loadTree()]);
  return tree.rows
    .filter((c) => !c.parent_id && tree.active.get(c.id))
    .sort((a, b) => a.sort_order - b.sort_order || a.name_en.localeCompare(b.name_en))
    .map((c) => ({ id: c.id, name: access.nameOf(c) }));
}

// GET /api/v1/partner-applications/categories  (signed in) -> { items: [{ id, name }] }   the Category dropdown
export const categories = route(async ({ member, locale }) => ok({ items: await categoryChoices(member.id, locale) }), { empty: { items: [] } });

async function sendReceivedEmail(id: string, body: z.infer<typeof applicationBody>) {
  try {
    const info = await queryOne<{ name_en: string; name_ar: string; support_email: string | null }>(
      `SELECT c.name_en, c.name_ar, (SELECT email FROM support_contact WHERE id = 1) AS support_email FROM categories c WHERE c.id = $1`,
      [body.categoryId],
    );
    await sendMail(
      applicationReceivedEmail({
        to: body.email,
        contactName: body.contactName,
        businessName: body.businessName,
        category: { en: info?.name_en ?? "", ar: info?.name_ar ?? "" },
        locationsCount: body.locationsCount,
        phone: body.phone,
        reference: id,
        supportEmail: info?.support_email || "hello@tamelite.com",
      }),
    );
  } catch (error) {
    console.error("[partner-applications] the received email wasn't sent:", (error as Error).message);
  }
}

// POST /api/v1/partner-applications  (signed in)
//   { businessName, categoryId, locationsCount, contactName, phone, email, website?, about? } -> { id, status: "pending", submittedAt }
export const submit = route(async ({ req, member, locale }) => {
  if (hitRateLimit(`partner-application:${member.id}`, 5, 24 * 60 * 60_000)) {
    throw new AppError("TOO_MANY_ATTEMPTS", "You've sent several applications today. Please try again tomorrow.");
  }
  const body = await parseBody(req, applicationBody);
  if (!(await categoryChoices(member.id, locale)).some((c) => c.id === body.categoryId)) {
    throw new AppError("CATEGORY_NOT_FOUND", "This category isn't available");
  }
  const row = await queryOne<{ id: string; created_at: Date }>(
    `INSERT INTO partner_applications (member_id, business_name, category_id, locations_count, contact_name, phone, email, website, about)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id, created_at`,
    [member.id, body.businessName, body.categoryId, body.locationsCount, body.contactName, body.phone, body.email, body.website, body.about],
  );
  // "We've received your application" to the contact email; not waited for, and a failed email never fails the application
  void sendReceivedEmail(row!.id, body);
  return created({ id: row!.id, status: "pending", submittedAt: row!.created_at.toISOString() });
});

// GET /api/v1/partner-applications?page=&pageSize=  (signed in)
//   -> { items: [{ id, businessName, status, submittedAt, decidedAt }], total, page, pageSize, hasMore }   the member's own, the latest first
export const mine = route(
  async ({ req, member }) => {
    const { page, pageSize } = parseQuery(req, pageQuery);
    const rows = await queryRows<{ id: string; business_name: string; status: string; created_at: Date; reviewed_at: Date | null }>(
      `SELECT id, business_name, status, created_at, reviewed_at FROM partner_applications WHERE member_id = $1 ORDER BY created_at DESC`,
      [member.id],
    );
    const items = rows.map((r) => ({
      id: r.id,
      businessName: r.business_name,
      status: r.status,
      submittedAt: r.created_at.toISOString(),
      decidedAt: r.reviewed_at?.toISOString() ?? null,
    }));
    return ok(pageOf(items, page, pageSize));
  },
  { empty: { items: [], total: 0, page: 1, pageSize: 10, hasMore: false } },
);
