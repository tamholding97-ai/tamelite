import { created, ok } from "@/lib/response";
import { parseBody, route } from "@/middleware/route";
import { addArticle, editArticle, getArticles, getContact, removeArticle, reorderArticles, restoreContact, saveContact } from "./support.service";
import { articleBody, contactBody, deleteArticleBody, reorderBody, restoreContactBody, updateArticleBody } from "./support.validation";

const manage = { permission: "support.manage" };

// GET /api/v1/support/articles -> { items }   the Help & Support questions, in the app's order
export const listArticles = route(async ({ locale }) => ok(await getArticles(locale)), manage);

// POST /api/v1/support/articles  { questionEn, questionAr, answerEn, answerAr, isActive? }
export const createArticle = route(async ({ req, user, locale }) => created(await addArticle(await parseBody(req, articleBody), user.id, locale)), manage);

// PATCH /api/v1/support/articles/:id  { questionEn?, questionAr?, answerEn?, answerAr?, isActive? }
export const updateArticle = route<{ id: string }>(
  async ({ req, params, user, locale }) => ok(await editArticle(params.id, await parseBody(req, updateArticleBody), user.id, locale)),
  manage,
);

// DELETE /api/v1/support/articles/:id  { password } -> deleted (kept in the database)
export const deleteArticle = route<{ id: string }>(
  async ({ req, params, user }) => ok(await removeArticle(params.id, user.id, (await parseBody(req, deleteArticleBody)).password)),
  manage,
);

// PUT /api/v1/support/articles/order  { ids: [...] } -> the list in its new order
export const orderArticles = route(async ({ req, locale }) => ok(await reorderArticles((await parseBody(req, reorderBody)).ids, locale)), manage);

// GET /api/v1/support/contact -> the Contact Support screen, who changed it last, and its history
export const contact = route(async () => ok(await getContact()), manage);

// PUT /api/v1/support/contact  { email, titleEn, titleAr, textEn, textAr, tipsEn: [], tipsAr: [], password, emailConfirm?, allowDomainChange? }
// A new email: super admin only, typed twice; another domain needs allowDomainChange.
export const updateContact = route(async ({ req, user }) => ok(await saveContact(await parseBody(req, contactBody), user)), manage);

// POST /api/v1/support/contact/history/:id/restore  { password, allowDomainChange? } -> the box, now as it was then
export const restoreContactRoute = route<{ id: string }>(
  async ({ req, params, user }) => ok(await restoreContact(params.id, await parseBody(req, restoreContactBody), user)),
  manage,
);
