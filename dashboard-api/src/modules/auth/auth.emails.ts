import { escapeHtml, type Mail } from "@/lib/mailer";

/** Forgot password: the reset link, in English and Arabic. */
export function resetLinkEmail(input: { name: string; email: string; link: string; minutes: number }): Mail {
  const { name, link, minutes } = input;
  const text = [
    `Hello ${name},`,
    "",
    "Someone asked to reset the password for your TAM Elite dashboard account.",
    `Choose a new password here (the link works once, for ${minutes} minutes):`,
    link,
    "If it wasn't you, ignore this email: your password stays the same.",
    "",
    "---",
    "",
    `مرحبًا ${name}،`,
    "",
    "طلب أحدهم إعادة تعيين كلمة المرور لحسابك في لوحة تحكم TAM Elite.",
    `اختر كلمة مرور جديدة من هنا (الرابط صالح مرة واحدة لمدة ${minutes} دقيقة):`,
    link,
    "إذا لم تكن أنت، تجاهل هذه الرسالة: ستبقى كلمة المرور كما هي.",
  ].join("\n");

  const href = escapeHtml(link);
  const button = (label: string) =>
    `<p style="margin:20px 0"><a href="${href}" style="display:inline-block;background:#11718c;color:#ffffff;text-decoration:none;font-weight:bold;padding:12px 22px;border-radius:10px">${label}</a></p>`;
  const html = `<!doctype html>
<html><body style="margin:0;padding:24px;background:#eef2f5;font-family:Arial,Helvetica,sans-serif;color:#13232b">
  <div style="max-width:520px;margin:0 auto;background:#ffffff;border-radius:14px;padding:28px">
    <div dir="ltr" lang="en">
      <h1 style="margin:0 0 12px;font-size:20px">Reset your dashboard password</h1>
      <p>Hello ${escapeHtml(name)},</p>
      <p>Someone asked to reset the password for your TAM Elite dashboard account.</p>
      ${button("Choose a new password")}
      <p style="color:#5b6b7a">The link works once, for ${minutes} minutes. If it wasn't you, ignore this email: your password stays the same.</p>
    </div>
    <hr style="border:0;border-top:1px solid #dde3ea;margin:24px 0">
    <div dir="rtl" lang="ar" style="text-align:right">
      <h1 style="margin:0 0 12px;font-size:20px">إعادة تعيين كلمة مرور لوحة التحكم</h1>
      <p>مرحبًا ${escapeHtml(name)}،</p>
      <p>طلب أحدهم إعادة تعيين كلمة المرور لحسابك في لوحة تحكم TAM Elite.</p>
      ${button("اختر كلمة مرور جديدة")}
      <p style="color:#5b6b7a">الرابط صالح مرة واحدة لمدة ${minutes} دقيقة. إذا لم تكن أنت، تجاهل هذه الرسالة: ستبقى كلمة المرور كما هي.</p>
    </div>
    <p style="margin-top:24px;font-size:12px;color:#8a97a3;word-break:break-all" dir="ltr">${href}</p>
  </div>
</body></html>`;

  return { to: input.email, subject: "Reset your TAM Elite dashboard password · إعادة تعيين كلمة المرور", text, html };
}
