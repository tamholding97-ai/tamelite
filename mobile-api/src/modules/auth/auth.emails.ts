import { escapeHtml, type Mail } from "@/lib/mailer";

/** Forgot password: the 6-digit code, in English and Arabic. */
export function resetCodeEmail(input: { name: string; email: string; code: string; minutes: number }): Mail {
  const { name, code, minutes } = input;
  const text = [
    `Hello ${name},`,
    "",
    `Your TAM Elite password reset code is: ${code}`,
    `It expires in ${minutes} minutes. If you didn't ask to reset your password, you can ignore this email.`,
    "",
    "---",
    "",
    `مرحبًا ${name}،`,
    "",
    `رمز إعادة تعيين كلمة المرور في TAM Elite هو: ${code}`,
    `تنتهي صلاحيته خلال ${minutes} دقيقة. إذا لم تطلب إعادة تعيين كلمة المرور، يمكنك تجاهل هذه الرسالة.`,
  ].join("\n");

  const codeBox = `<p style="margin:16px 0;font-family:Consolas,Menlo,monospace;font-size:30px;font-weight:bold;letter-spacing:8px;text-align:center" dir="ltr">${code}</p>`;
  const html = `<!doctype html>
<html><body style="margin:0;padding:24px;background:#eef2f5;font-family:Arial,Helvetica,sans-serif;color:#13232b">
  <div style="max-width:520px;margin:0 auto;background:#ffffff;border-radius:14px;padding:28px">
    <div dir="ltr" lang="en">
      <h1 style="margin:0 0 12px;font-size:20px">Reset your password</h1>
      <p>Hello ${escapeHtml(name)},</p>
      <p>Enter this code in the TAM Elite app:</p>
      ${codeBox}
      <p style="color:#5b6b7a">It expires in ${minutes} minutes. If you didn't ask to reset your password, you can ignore this email.</p>
    </div>
    <hr style="border:0;border-top:1px solid #dde3ea;margin:24px 0">
    <div dir="rtl" lang="ar" style="text-align:right">
      <h1 style="margin:0 0 12px;font-size:20px">إعادة تعيين كلمة المرور</h1>
      <p>مرحبًا ${escapeHtml(name)}،</p>
      <p>أدخل هذا الرمز في تطبيق TAM Elite:</p>
      ${codeBox}
      <p style="color:#5b6b7a">تنتهي صلاحيته خلال ${minutes} دقيقة. إذا لم تطلب إعادة تعيين كلمة المرور، يمكنك تجاهل هذه الرسالة.</p>
    </div>
  </div>
</body></html>`;

  return { to: input.email, subject: `${code} is your TAM Elite reset code · رمز إعادة التعيين`, text, html };
}
