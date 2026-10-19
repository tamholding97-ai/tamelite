import { SUPER_ADMIN_ROLE, type Locale } from "@/config/constants";
import { confirmPassword } from "@/lib/confirm-password";
import { db, queryOne, queryRows, withTransaction } from "@/lib/db";
import { AppError } from "@/lib/errors";
import type { AuthUser } from "@/modules/auth/auth.types";
import { isUuid } from "@/utils/validation";
import type { ArticleBody, ContactBody, ContactValues, UpdateArticleBody } from "./support.validation";

// Help & Support in the app: the questions (FAQ, in the dashboard's order) and the Contact Support
// screen (email, title, text and tips). Deleting a question only marks it deleted (kept), and needs
// the admin's password.
//
// The Contact Support box is guarded against mistakes: every save (and restore) needs the admin's
// password; only the super admin can change the email, typed twice; moving it to another domain is
// confirmed a second time (`allowDomainChange`); and every save is kept, so one can be put back.

interface ArticleRow {
  id: string;
  question_en: string;
  question_ar: string;
  answer_en: string;
  answer_ar: string;
  sort_order: number;
  status: "active" | "inactive";
  updated_at: Date;
}

const notFound = () => new AppError("HELP_ARTICLE_NOT_FOUND", "Question not found");
const pick = (en: string, ar: string, locale: Locale) => (locale === "ar" ? ar || en : en);

const presentArticle = (r: ArticleRow, locale: Locale) => ({
  id: r.id,
  question: pick(r.question_en, r.question_ar, locale),
  questionEn: r.question_en,
  questionAr: r.question_ar,
  answerEn: r.answer_en,
  answerAr: r.answer_ar,
  isActive: r.status === "active",
  updatedAt: r.updated_at.toISOString(),
});

const SELECT = `SELECT id, question_en, question_ar, answer_en, answer_ar, sort_order, status, updated_at FROM help_articles WHERE deleted_at IS NULL`;

export async function getArticles(locale: Locale) {
  const rows = await queryRows<ArticleRow>(`${SELECT} ORDER BY sort_order, created_at`);
  return { items: rows.map((r) => presentArticle(r, locale)) };
}

async function findArticle(id: string) {
  const row = isUuid(id) ? await queryOne<ArticleRow>(`${SELECT} AND id = $1`, [id]) : null;
  if (!row) throw notFound();
  return row;
}

export async function addArticle(input: ArticleBody, userId: string, locale: Locale) {
  const row = await queryOne<{ id: string }>(
    `INSERT INTO help_articles (question_en, question_ar, answer_en, answer_ar, status, created_by, updated_by, sort_order)
     VALUES ($1, $2, $3, $4, $5, $6, $6, (SELECT COALESCE(max(sort_order), 0) + 10 FROM help_articles WHERE deleted_at IS NULL))
     RETURNING id`,
    [input.questionEn, input.questionAr, input.answerEn, input.answerAr, input.isActive ? "active" : "inactive", userId],
  );
  return presentArticle(await findArticle(row!.id), locale);
}

export async function editArticle(id: string, changes: UpdateArticleBody, userId: string, locale: Locale) {
  const current = await findArticle(id);
  await db.query(
    `UPDATE help_articles SET question_en = $2, question_ar = $3, answer_en = $4, answer_ar = $5, status = $6, updated_by = $7 WHERE id = $1`,
    [
      id,
      changes.questionEn ?? current.question_en,
      changes.questionAr ?? current.question_ar,
      changes.answerEn ?? current.answer_en,
      changes.answerAr ?? current.answer_ar,
      changes.isActive === undefined ? current.status : changes.isActive ? "active" : "inactive",
      userId,
    ],
  );
  return presentArticle(await findArticle(id), locale);
}

/** Deleted: hidden everywhere, kept in the database. Asks for the admin's password. */
export async function removeArticle(id: string, userId: string, password: string) {
  await findArticle(id);
  await confirmPassword(userId, password, "help-question-delete");
  await db.query(`UPDATE help_articles SET deleted_at = now(), deleted_by = $2 WHERE id = $1`, [id, userId]);
  return { id, deleted: true };
}

/** The order the app shows them in (the ids in the new order). */
export async function reorderArticles(ids: string[], locale: Locale) {
  await withTransaction(async (tx) => {
    for (const [i, id] of ids.entries()) await tx.query(`UPDATE help_articles SET sort_order = $2 WHERE id = $1 AND deleted_at IS NULL`, [id, (i + 1) * 10]);
  });
  return getArticles(locale);
}

interface ContactRow {
  email: string;
  title_en: string;
  title_ar: string;
  text_en: string;
  text_ar: string;
  tips_en: string[];
  tips_ar: string[];
  updated_at: Date;
}

const presentContact = (r: Omit<ContactRow, "updated_at">) => ({
  email: r.email,
  titleEn: r.title_en,
  titleAr: r.title_ar,
  textEn: r.text_en,
  textAr: r.text_ar,
  tipsEn: r.tips_en,
  tipsAr: r.tips_ar,
});

/** The box, who changed it last, and its last 30 saves (newest first; the first one is what's live). */
export async function getContact() {
  const [r, history] = await Promise.all([
    queryOne<ContactRow & { updated_by_name: string | null }>(
      `SELECT c.email, c.title_en, c.title_ar, c.text_en, c.text_ar, c.tips_en, c.tips_ar, c.updated_at, u.name AS updated_by_name
       FROM support_contact c LEFT JOIN users u ON u.id = c.updated_by WHERE c.id = 1`,
    ),
    queryRows<Omit<ContactRow, "updated_at"> & { id: string; changed_at: Date; changed_by_name: string | null }>(
      `SELECT h.id, h.email, h.title_en, h.title_ar, h.text_en, h.text_ar, h.tips_en, h.tips_ar, h.changed_at, u.name AS changed_by_name
       FROM support_contact_changes h LEFT JOIN users u ON u.id = h.changed_by ORDER BY h.changed_at DESC LIMIT 30`,
    ),
  ]);
  return {
    ...presentContact(r!),
    updatedAt: r!.updated_at.toISOString(),
    updatedBy: r!.updated_by_name,
    history: history.map((h) => ({ id: h.id, ...presentContact(h), changedAt: h.changed_at.toISOString(), changedBy: h.changed_by_name })),
  };
}

const domainOf = (email: string) => email.split("@")[1] ?? "";

/** Checks the new box against mistakes, then saves it and keeps the change. */
async function applyContact(v: ContactValues, user: AuthUser, opts: { emailConfirm?: string; allowDomainChange?: boolean; checkConfirm: boolean }) {
  const current = (await queryOne<{ email: string }>(`SELECT email FROM support_contact WHERE id = 1`))!;
  if (v.email !== current.email) {
    if (user.role_key !== SUPER_ADMIN_ROLE) throw new AppError("SUPPORT_EMAIL_SUPER_ADMIN_ONLY", "Only the super admin can change the support email");
    if (opts.checkConfirm && opts.emailConfirm !== v.email) throw new AppError("SUPPORT_EMAIL_MISMATCH", "The two emails aren't the same");
    if (!opts.allowDomainChange && domainOf(v.email) !== domainOf(current.email)) {
      throw new AppError("SUPPORT_EMAIL_DOMAIN_CHANGED", `The email moves from @${domainOf(current.email)} to @${domainOf(v.email)}: confirm it again`);
    }
  }
  const values = [v.email, v.titleEn, v.titleAr, v.textEn, v.textAr, v.tipsEn, v.tipsAr, user.id];
  await withTransaction(async (tx) => {
    await tx.query(
      `UPDATE support_contact SET email = $1, title_en = $2, title_ar = $3, text_en = $4, text_ar = $5, tips_en = $6, tips_ar = $7,
              updated_by = $8, updated_at = now() WHERE id = 1`,
      values,
    );
    await tx.query(
      `INSERT INTO support_contact_changes (email, title_en, title_ar, text_en, text_ar, tips_en, tips_ar, changed_by) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      values,
    );
  });
}

export async function saveContact(input: ContactBody, user: AuthUser) {
  const { password, emailConfirm, allowDomainChange, ...values } = input;
  await confirmPassword(user.id, password, "support-contact");
  await applyContact(values, user, { emailConfirm, allowDomainChange, checkConfirm: true });
  return getContact();
}

/** Puts an earlier save back (the same checks; the email isn't typed again, it was before). */
export async function restoreContact(changeId: string, input: { password: string; allowDomainChange?: boolean }, user: AuthUser) {
  const row = isUuid(changeId)
    ? await queryOne<Omit<ContactRow, "updated_at">>(`SELECT email, title_en, title_ar, text_en, text_ar, tips_en, tips_ar FROM support_contact_changes WHERE id = $1`, [changeId])
    : null;
  if (!row) throw new AppError("NOT_FOUND", "This change doesn't exist");
  await confirmPassword(user.id, input.password, "support-contact");
  await applyContact(presentContact(row), user, { allowDomainChange: input.allowDomainChange, checkConfirm: false });
  return getContact();
}
