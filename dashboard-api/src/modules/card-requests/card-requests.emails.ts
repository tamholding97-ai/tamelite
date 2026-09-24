import { env } from "@/config/env";
import { escapeHtml, type Mail } from "@/lib/mailer";
import { formatDay } from "@/modules/membership/membership.emails";

/**
 * Sent when a super admin approves a card request and a new member is registered, and again
 * (`resend`) when a super admin issues a new temporary password.
 * English and Arabic together: we don't know the member's language yet.
 */
export function welcomeMemberEmail(input: {
  name: string;
  email: string;
  temporaryPassword: string;
  cardTypeNameEn: string;
  cardTypeNameAr: string;
  cardNumber?: string | null;
  /** Last day of the membership (YYYY-MM-DD); null = lifetime; undefined = don't mention */
  validUntil?: string | null;
  resend?: boolean;
}): Mail {
  const resend = Boolean(input.resend);
  const cardLines = {
    en: [
      ...(input.cardNumber ? [`  Card number: ${input.cardNumber}`] : []),
      ...(input.validUntil !== undefined ? [`  Valid until: ${input.validUntil ? formatDay(input.validUntil, "en") : "Lifetime"}`] : []),
    ],
    ar: [
      ...(input.cardNumber ? [`  رقم البطاقة: ${input.cardNumber}`] : []),
      ...(input.validUntil !== undefined ? [`  صالحة حتى: ${input.validUntil ? formatDay(input.validUntil, "ar") : "مدى الحياة"}`] : []),
    ],
  };
  const appUrl = env().MEMBER_APP_URL || null;
  const { name, email, temporaryPassword: password } = input;

  const text = [
    `Hello ${name},`,
    "",
    resend
      ? "Here is a new temporary password for your TAM Elite membership. The previous one no longer works."
      : `Your TAM Elite membership is ready, with a ${input.cardTypeNameEn} card.`,
    "Sign in to the TAM Elite app with:",
    `  Email: ${email}`,
    `  Temporary password: ${password}`,
    ...cardLines.en,
    "You'll be asked to choose your own password when you first sign in.",
    ...(appUrl ? [`Get the app: ${appUrl}`] : []),
    "",
    "---",
    "",
    `مرحبًا ${name}،`,
    "",
    resend
      ? "إليك كلمة مرور مؤقتة جديدة لعضويتك في TAM Elite. كلمة المرور السابقة لم تعد صالحة."
      : `عضويتك في TAM Elite جاهزة، مع بطاقة ${input.cardTypeNameAr}.`,
    "سجّل الدخول إلى تطبيق TAM Elite باستخدام:",
    `  البريد الإلكتروني: ${email}`,
    `  كلمة المرور المؤقتة: ${password}`,
    ...cardLines.ar,
    "سيُطلب منك اختيار كلمة مرور خاصة بك عند تسجيل الدخول لأول مرة.",
    ...(appUrl ? [`حمّل التطبيق: ${appUrl}`] : []),
  ].join("\n");

  const h = { name: escapeHtml(name), email: escapeHtml(email), password: escapeHtml(password) };
  const credentials = (emailLabel: string, passwordLabel: string) => `
    <table role="presentation" cellpadding="0" cellspacing="0" style="margin:16px 0;border:1px solid #dde3ea;border-radius:10px;background:#f6f8fa">
      <tr><td style="padding:12px 16px 4px;font-size:12px;color:#5b6b7a">${emailLabel}</td></tr>
      <tr><td style="padding:0 16px 10px;font-size:15px" dir="ltr">${h.email}</td></tr>
      <tr><td style="padding:4px 16px 4px;font-size:12px;color:#5b6b7a">${passwordLabel}</td></tr>
      <tr><td style="padding:0 16px 12px;font-family:Consolas,Menlo,monospace;font-size:20px;font-weight:bold;letter-spacing:1px" dir="ltr">${h.password}</td></tr>
    </table>`;
  const appLink = (label: string) =>
    appUrl ? `<p><a href="${escapeHtml(appUrl)}" style="color:#11718c;font-weight:bold">${label}</a></p>` : "";

  const html = `<!doctype html>
<html><body style="margin:0;padding:24px;background:#eef2f5;font-family:Arial,Helvetica,sans-serif;color:#13232b">
  <div style="max-width:520px;margin:0 auto;background:#ffffff;border-radius:14px;padding:28px">
    <div dir="ltr" lang="en">
      <h1 style="margin:0 0 12px;font-size:20px">${resend ? "Your new temporary password" : "Welcome to TAM Elite"}</h1>
      <p>Hello ${h.name},</p>
      <p>${
        resend
          ? "Here is a new temporary password. The previous one no longer works."
          : `Your membership is ready, with a <strong>${escapeHtml(input.cardTypeNameEn)}</strong> card.`
      } Sign in to the TAM Elite app with:</p>
      ${credentials("Email", "Temporary password")}
      ${cardLines.en.map((l) => `<p style="margin:4px 0;color:#5b6b7a">${escapeHtml(l.trim())}</p>`).join("")}
      <p>You'll be asked to choose your own password when you first sign in.</p>
      ${appLink("Get the app")}
    </div>
    <hr style="border:0;border-top:1px solid #dde3ea;margin:24px 0">
    <div dir="rtl" lang="ar" style="text-align:right">
      <h1 style="margin:0 0 12px;font-size:20px">${resend ? "كلمة المرور المؤقتة الجديدة" : "مرحبًا بك في TAM Elite"}</h1>
      <p>مرحبًا ${h.name}،</p>
      <p>${
        resend
          ? "إليك كلمة مرور مؤقتة جديدة. كلمة المرور السابقة لم تعد صالحة."
          : `عضويتك جاهزة، مع بطاقة <strong>${escapeHtml(input.cardTypeNameAr)}</strong>.`
      } سجّل الدخول إلى تطبيق TAM Elite باستخدام:</p>
      ${credentials("البريد الإلكتروني", "كلمة المرور المؤقتة")}
      ${cardLines.ar.map((l) => `<p style="margin:4px 0;color:#5b6b7a">${escapeHtml(l.trim())}</p>`).join("")}
      <p>سيُطلب منك اختيار كلمة مرور خاصة بك عند تسجيل الدخول لأول مرة.</p>
      ${appLink("حمّل التطبيق")}
    </div>
  </div>
</body></html>`;

  return {
    to: email,
    subject: resend
      ? "Your new TAM Elite temporary password · كلمة المرور المؤقتة الجديدة في TAM Elite"
      : "Your TAM Elite membership is ready · عضويتك في TAM Elite جاهزة",
    text,
    html,
  };
}
