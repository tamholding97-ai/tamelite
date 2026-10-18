import type { Locale } from "@/config/constants";
import { queryOne, withTransaction } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { sendMail } from "@/lib/mailer";
import { categoryLookup } from "@/modules/categories/categories.service";
import { notifyMember } from "@/modules/notifications/notifications.service";
import { findPartner } from "@/modules/partners/partners.repository";
import { checkPartnerName } from "@/modules/partners/partners.service";
import { isUuid } from "@/utils/validation";
import {
  applicationCounts,
  decideApplication,
  findApplication,
  insertPartnerFromApplication,
  listApplications,
  lockPendingApplication,
  type ApplicationRow,
} from "./partner-applications.repository";
import { applicationApprovedEmail } from "./partner-applications.emails";
import type { ApproveBody, ListApplicationsQuery, RejectBody } from "./partner-applications.validation";

// "Apply to Become a Partner" (from the app): the super admin approves or rejects each application.
// Approving makes a new, inactive partner from it (to finish in Partners), or links an existing one.
// Never deleted; the applicant gets a notification with the decision, and an approval also emails a
// "Welcome to TAM Elite" to the application's contact email.

const notFound = () => new AppError("APPLICATION_NOT_FOUND", "Application not found");

type Lookup = Awaited<ReturnType<typeof categoryLookup>>;

function present(row: ApplicationRow, categories: Lookup) {
  return {
    id: row.id,
    businessName: row.business_name,
    /** { id, name, path, isShown } */
    category: categories.present(row.category_id),
    locationsCount: row.locations_count,
    contactName: row.contact_name,
    phone: row.phone,
    email: row.email,
    website: row.website,
    about: row.about,
    status: row.status,
    reviewNote: row.review_note,
    reviewedBy: row.reviewed_by_name,
    reviewedAt: row.reviewed_at?.toISOString() ?? null,
    /** The partner made from it (or linked) when approved */
    partner: row.partner_id ? { id: row.partner_id, name: row.partner_name ?? "", isActive: row.partner_active === true } : null,
    /** The member who sent it from the app */
    member: row.member_id ? { id: row.member_id, name: row.member_name ?? "" } : null,
    createdAt: row.created_at.toISOString(),
  };
}

export async function getApplications(filters: ListApplicationsQuery, locale: Locale) {
  const [{ rows, total }, counts, categories] = await Promise.all([listApplications(filters), applicationCounts(), categoryLookup(locale)]);
  return { items: rows.map((r) => present(r, categories)), total, page: filters.page, pageSize: filters.pageSize, counts };
}

export async function getApplication(id: string, locale: Locale) {
  const row = isUuid(id) ? await findApplication(id) : null;
  if (!row) throw notFound();
  return present(row, await categoryLookup(locale));
}

async function decide(id: string, userId: string, work: (a: ApplicationRow, tx: Parameters<Parameters<typeof withTransaction>[0]>[0]) => Promise<{ status: "approved" | "rejected"; note: string; partnerId: string | null }>) {
  if (!isUuid(id) || !(await findApplication(id))) throw notFound();
  const decided = await withTransaction(async (tx) => {
    const a = await lockPendingApplication(id, tx);
    if (!a) throw new AppError("APPLICATION_ALREADY_DECIDED", "This application was already approved or rejected");
    const decision = await work(a, tx);
    await decideApplication(id, decision, userId, tx);
    return { a, decision };
  });
  // Tell the applicant (account notifications)
  if (decided.a.member_id) {
    const approved = decided.decision.status === "approved";
    await notifyMember(
      decided.a.member_id,
      "partner_application",
      approved
        ? {
            titleEn: "Your partner application is approved",
            titleAr: "تمت الموافقة على طلب الشراكة",
            bodyEn: `Welcome aboard, ${decided.a.business_name}! Our team will contact you to set up your offers.`,
            bodyAr: `أهلًا بكم، ${decided.a.business_name}! سيتواصل معكم فريقنا لإعداد عروضكم.`,
            data: { screen: "notifications" },
          }
        : {
            titleEn: "About your partner application",
            titleAr: "بخصوص طلب الشراكة",
            bodyEn: `Thank you for applying, ${decided.a.business_name}. We can't accept the application right now.${decided.decision.note ? ` ${decided.decision.note}` : ""}`,
            bodyAr: `شكرًا لتقديمكم، ${decided.a.business_name}. لا يمكننا قبول الطلب حاليًا.${decided.decision.note ? ` ${decided.decision.note}` : ""}`,
            data: { screen: "notifications" },
          },
      `partner_application:${id}`,
      // Approved: the "Welcome to TAM Elite" email goes to the application's contact email instead
      { email: !approved },
    );
  }
}

/** "Welcome to TAM Elite" to the contact email; never throws, and a failed email never undoes the approval. */
async function sendApprovedEmail(id: string) {
  try {
    const r = await queryOne<{
      email: string; contact_name: string; business_name: string; category_en: string | null; category_ar: string | null;
      reviewed_at: Date; support_email: string | null;
    }>(
      `SELECT a.email, a.contact_name, a.business_name, c.name_en AS category_en, c.name_ar AS category_ar,
              a.reviewed_at, (SELECT email FROM support_contact WHERE id = 1) AS support_email
       FROM partner_applications a LEFT JOIN categories c ON c.id = a.category_id
       WHERE a.id = $1 AND a.status = 'approved'`,
      [id],
    );
    if (!r?.email) return;
    await sendMail(
      applicationApprovedEmail({
        to: r.email,
        contactName: r.contact_name,
        businessName: r.business_name,
        category: { en: r.category_en ?? "", ar: r.category_ar ?? "" },
        approvedAt: r.reviewed_at,
        reference: id,
        supportEmail: r.support_email || "hello@tamelite.com",
      }),
    );
  } catch (error) {
    console.error("[partner-applications] the approved email wasn't sent:", (error as Error).message);
  }
}

/** Approve: a new inactive partner is made from it (or `partnerId` links an existing partner). */
export async function approveApplication(id: string, input: ApproveBody, userId: string, locale: Locale) {
  if (input.partnerId && !(await findPartner(input.partnerId))) throw new AppError("PARTNER_NOT_FOUND", "Partner not found");
  // A new partner from it can't take an existing partner's name: link that partner instead
  if (!input.partnerId) {
    const a = await queryOne<{ business_name: string }>(`SELECT business_name FROM partner_applications WHERE id = $1`, [id]);
    if (a) await checkPartnerName({ en: a.business_name, ar: a.business_name });
  }
  await decide(id, userId, async (a, tx) => ({
    status: "approved",
    note: input.note,
    partnerId: input.partnerId ?? (await insertPartnerFromApplication(a, userId, tx)),
  }));
  // Not waited for: the admin's screen doesn't wait on the mail server
  void sendApprovedEmail(id);
  return getApplication(id, locale);
}

export async function rejectApplication(id: string, input: RejectBody, userId: string, locale: Locale) {
  await decide(id, userId, async () => ({ status: "rejected", note: input.note, partnerId: null }));
  return getApplication(id, locale);
}
