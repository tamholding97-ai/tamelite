import { z } from "zod";

const text = (min: number, max: number) => z.string().trim().min(min).max(max);

export const articleBody = z.object({
  questionEn: text(1, 200),
  questionAr: text(1, 200),
  answerEn: text(1, 4000),
  answerAr: text(1, 4000),
  isActive: z.boolean().default(true),
});
export const updateArticleBody = articleBody
  .partial()
  .refine((v) => Object.keys(v).length > 0, "Nothing to update");
export const reorderBody = z.object({
  ids: z.array(z.string().uuid()).min(1).max(500),
});

const tips = z
  .array(z.string().trim().max(200))
  .max(10)
  .transform((list) => list.filter(Boolean));
const password = z.string().min(1, "Enter your password").max(200);
export const contactBody = z
  .object({
    email: z.string().trim().toLowerCase().email().max(254),
    titleEn: text(1, 100),
    titleAr: text(1, 100),
    textEn: text(0, 500),
    textAr: text(0, 500),
    tipsEn: tips,
    tipsAr: tips,
    /** The admin's password, asked on every save */
    password,
    /** A new email typed a second time (only when the email changes) */
    emailConfirm: z.string().trim().toLowerCase().max(254).optional(),
    /** Set after the dashboard's second confirmation: the email moves to another domain */
    allowDomainChange: z.boolean().optional(),
  })
  .refine((b) => b.tipsEn.length === b.tipsAr.length, {
    path: ["tipsAr"],
    message: "Write each tip in English and Arabic",
  });
export const restoreContactBody = z.object({
  password,
  allowDomainChange: z.boolean().optional(),
});
export const deleteArticleBody = z.object({ password });

export type ArticleBody = z.infer<typeof articleBody>;
export type UpdateArticleBody = z.infer<typeof updateArticleBody>;
export type ContactBody = z.infer<typeof contactBody>;
export type ContactValues = Omit<
  ContactBody,
  "password" | "emailConfirm" | "allowDomainChange"
>;
