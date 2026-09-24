import { escapeHtml, type Mail } from "@/lib/mailer";

/** "2026-10-23" -> "23 October 2026" / "٢٣ أكتوبر ٢٠٢٦". Dates are calendar days, so format in UTC. */
export function formatDay(isoDate: string, locale: "en" | "ar") {
  const [y, m, d] = isoDate.split("-").map(Number);
  return new Intl.DateTimeFormat(locale === "ar" ? "ar" : "en-GB", { dateStyle: "long", timeZone: "UTC" }).format(
    new Date(Date.UTC(y, m - 1, d)),
  );
}

/** Arabic counted noun after "بعد": 1 يوم واحد, 2 يومين, 3–10 أيام, 11+ يومًا. */
function arabicDays(n: number) {
  if (n === 1) return "يوم واحد";
  if (n === 2) return "يومين";
  return n <= 10 ? `${n} أيام` : `${n} يومًا`;
}

/**
 * Renewal reminder: 15 days before the membership ends, and on its last day.
 * English and Arabic together, like the welcome email.
 */
export function renewalReminderEmail(input: {
  name: string;
  email: string;
  endDate: string; // YYYY-MM-DD, the last valid day
  daysLeft: number;
  lastDay: boolean;
  cardNumber: string | null;
  cardTypeNameEn: string | null;
  cardTypeNameAr: string | null;
}): Mail {
  const endEn = formatDay(input.endDate, "en");
  const endAr = formatDay(input.endDate, "ar");
  const cardEn = input.cardTypeNameEn ? `${input.cardTypeNameEn} ` : "";
  const cardAr = input.cardTypeNameAr ? ` ${input.cardTypeNameAr}` : "";
  const numberEn = input.cardNumber ? ` (card ${input.cardNumber})` : "";
  const numberAr = input.cardNumber ? ` (رقم البطاقة ${input.cardNumber})` : "";

  const leadEn = input.lastDay
    ? `Your TAM Elite ${cardEn}membership${numberEn} ends today, ${endEn}.`
    : `Your TAM Elite ${cardEn}membership${numberEn} ends on ${endEn}, in ${input.daysLeft} day${input.daysLeft === 1 ? "" : "s"}.`;
  const leadAr = input.lastDay
    ? `تنتهي عضويتك${cardAr} في TAM Elite${numberAr} اليوم، ${endAr}.`
    : `تنتهي عضويتك${cardAr} في TAM Elite${numberAr} في ${endAr}، أي بعد ${arabicDays(input.daysLeft)}.`;
  const renewEn = "Renew your membership to keep using your card without interruption.";
  const renewAr = "جدّد عضويتك لتستمر في استخدام بطاقتك دون انقطاع.";

  const text = [`Hello ${input.name},`, "", leadEn, renewEn, "", "---", "", `مرحبًا ${input.name}،`, "", leadAr, renewAr].join("\n");

  const html = `<!doctype html>
<html><body style="margin:0;padding:24px;background:#eef2f5;font-family:Arial,Helvetica,sans-serif;color:#13232b">
  <div style="max-width:520px;margin:0 auto;background:#ffffff;border-radius:14px;padding:28px">
    <div dir="ltr" lang="en">
      <h1 style="margin:0 0 12px;font-size:20px">${input.lastDay ? "Your membership ends today" : "Time to renew your membership"}</h1>
      <p>Hello ${escapeHtml(input.name)},</p>
      <p>${escapeHtml(leadEn)}</p>
      <p>${renewEn}</p>
    </div>
    <hr style="border:0;border-top:1px solid #dde3ea;margin:24px 0">
    <div dir="rtl" lang="ar" style="text-align:right">
      <h1 style="margin:0 0 12px;font-size:20px">${input.lastDay ? "تنتهي عضويتك اليوم" : "حان وقت تجديد عضويتك"}</h1>
      <p>مرحبًا ${escapeHtml(input.name)}،</p>
      <p>${escapeHtml(leadAr)}</p>
      <p>${renewAr}</p>
    </div>
  </div>
</body></html>`;

  return {
    to: input.email,
    subject: input.lastDay
      ? "Your TAM Elite membership ends today · تنتهي عضويتك في TAM Elite اليوم"
      : `Your TAM Elite membership ends on ${endEn} · تنتهي عضويتك في TAM Elite قريبًا`,
    text,
    html,
  };
}
