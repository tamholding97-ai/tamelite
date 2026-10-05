import { formatCardNumber } from "@/lib/card-number";
import { queryOne } from "@/lib/db";
import { escapeHtml, sendMail, type Mail } from "@/lib/mailer";

// "Offer redeemed": sent to the member's email right after the partner's staff confirm a redemption,
// in English and Arabic. A receipt (what, where, when, how much they saved) and a way to report it if
// it wasn't them. Never blocks or fails the redemption.

const BRAND = "#0e4a5c";
const ACCENT = "#e08a1e";
const MUTED = "#5b6b7a";
const LINE = "#dde3ea";

type Row = {
  email: string | null;
  name: string | null;
  card_number: string | null;
  title_en: string;
  title_ar: string;
  partner_en: string;
  partner_ar: string | null;
  branch_en: string | null;
  branch_ar: string | null;
  original_price: string | null;
  offer_price: string | null;
  savings: string | null;
  currency: string;
  redeemed_at: Date;
  available_again_at: Date;
  source: string;
  support_email: string | null;
};

const qatar = (d: Date, locale: "en" | "ar", time: boolean) =>
  new Intl.DateTimeFormat(locale === "ar" ? "ar-QA" : "en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    ...(time ? { hour: "numeric", minute: "2-digit" } : {}),
    timeZone: "Asia/Qatar",
  }).format(d);

const money = (v: string | null, currency: string) => (v === null ? null : `${currency} ${Number(v).toLocaleString("en-US", { maximumFractionDigits: 2 })}`);

const T = {
  en: {
    title: "Offer redeemed",
    hello: (n: string) => `Hello ${n},`,
    intro: "You've just used an offer with your TAM Elite membership. Here are the details:",
    saved: "You saved",
    rows: { offer: "Offer", where: "Where", when: "When", price: "Price", how: "Redeemed with", card: "Card number", reference: "Reference", again: "Available again" },
    how: { app_qr: "The TAM Elite app", card_qr: "Your membership card", code: "Partner code" } as Record<string, string>,
    notYou: (email: string) =>
      `Wasn't you? Write to us right away at <a href="mailto:${email}" style="color:${BRAND}">${email}</a> with the reference above.`,
    notYouText: (email: string) => `Wasn't you? Write to us right away at ${email} with the reference above.`,
    regards: "Kind regards,",
    team: "The TAM Elite Team",
    footer: "You're receiving this email because an offer was redeemed with your TAM Elite membership.",
  },
  ar: {
    title: "تم استخدام العرض",
    hello: (n: string) => `مرحبًا ${n}،`,
    intro: "استخدمت للتو عرضًا بعضوية TAM Elite. إليك التفاصيل:",
    saved: "وفّرت",
    rows: { offer: "العرض", where: "المكان", when: "الوقت", price: "السعر", how: "طريقة الاستخدام", card: "رقم البطاقة", reference: "رقم المرجع", again: "متاح مجددًا" },
    how: { app_qr: "تطبيق TAM Elite", card_qr: "بطاقة العضوية", code: "رمز الشريك" } as Record<string, string>,
    notYou: (email: string) => `لست أنت؟ راسلنا فورًا على <a href="mailto:${email}" style="color:${BRAND}" dir="ltr">${email}</a> مع رقم المرجع أعلاه.`,
    notYouText: (email: string) => `لست أنت؟ راسلنا فورًا على ${email} مع رقم المرجع أعلاه.`,
    regards: "مع أطيب التحيات،",
    team: "فريق TAM Elite",
    footer: "تصلك هذه الرسالة لأن عرضًا استُخدم بعضوية TAM Elite الخاصة بك.",
  },
};

export function redemptionEmail(r: Row & { email: string }, reference: string): Mail {
  const support = escapeHtml(r.support_email || "hello@tamelite.com");
  const saved = money(r.savings, r.currency);
  const section = (lang: "en" | "ar") => {
    const t = T[lang];
    const rtl = lang === "ar";
    const align = rtl ? "right" : "left";
    const title = escapeHtml(lang === "ar" ? r.title_ar || r.title_en : r.title_en);
    const place = escapeHtml([lang === "ar" ? r.partner_ar || r.partner_en : r.partner_en, lang === "ar" ? r.branch_ar || r.branch_en : r.branch_en].filter(Boolean).join(" · "));
    const was = money(r.original_price, r.currency);
    const now = money(r.offer_price, r.currency);
    const row = (label: string, value: string | null, ltr = false) =>
      value
        ? `<tr><td style="padding:7px 0;color:${MUTED};font-size:14px;width:40%;text-align:${align};vertical-align:top">${label}</td>
           <td style="padding:7px 0;font-size:14px;font-weight:bold;text-align:${align}"${ltr ? ' dir="ltr"' : ""}>${value}</td></tr>`
        : "";
    return `
    <div dir="${rtl ? "rtl" : "ltr"}" lang="${lang}" style="text-align:${align}">
      <h1 style="margin:0 0 14px;font-size:22px;color:${BRAND}">${t.title}</h1>
      <p style="margin:0 0 10px;font-size:15px">${t.hello(escapeHtml(r.name || ""))}</p>
      <p style="margin:0 0 18px;font-size:15px;line-height:1.6">${t.intro}</p>
      ${
        saved
          ? `<div style="background:${BRAND};color:#ffffff;border-radius:12px;padding:16px 18px;margin:0 0 18px;text-align:center">
               <div style="font-size:13px;letter-spacing:0.5px;color:#bcd3da">${t.saved}</div>
               <div style="font-size:28px;font-weight:bold;margin-top:2px" dir="ltr">${saved}</div>
             </div>`
          : ""
      }
      <div style="background:#f6f8fa;border:1px solid ${LINE};border-radius:12px;padding:8px 18px;margin:0 0 18px">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse">
          ${row(t.rows.offer, title)}
          ${row(t.rows.where, place)}
          ${row(t.rows.when, qatar(r.redeemed_at, lang, true))}
          ${row(t.rows.price, was && now ? `<span style="text-decoration:line-through;color:${MUTED};font-weight:normal">${was}</span> ${now}` : null, true)}
          ${row(t.rows.how, t.how[r.source] ?? null)}
          ${row(t.rows.card, formatCardNumber(r.card_number), true)}
          ${row(t.rows.reference, reference, true)}
          ${row(t.rows.again, qatar(r.available_again_at, lang, false))}
        </table>
      </div>
      <p style="margin:0 0 18px;font-size:14px;line-height:1.6;color:${MUTED}">${t.notYou(support)}</p>
      <p style="margin:0;font-size:15px">${t.regards}</p>
      <p style="margin:2px 0 0;font-size:15px;font-weight:bold">${t.team}</p>
    </div>`;
  };

  const html = `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:24px 12px;background:#eef2f5;font-family:Arial,Helvetica,sans-serif;color:#13232b">
  <div style="display:none;max-height:0;overflow:hidden">${saved ? `You saved ${saved}. ` : ""}Offer redeemed with your TAM Elite membership.</div>
  <div style="max-width:560px;margin:0 auto">
    <div style="background:${BRAND};border-radius:14px 14px 0 0;padding:22px 28px">
      <span style="display:inline-block;width:36px;height:36px;line-height:36px;border-radius:18px;background:${ACCENT};color:#ffffff;font-weight:bold;font-size:14px;text-align:center;vertical-align:middle">TE</span>
      <span style="color:#ffffff;font-size:18px;font-weight:bold;vertical-align:middle;margin-left:10px">TAM Elite</span>
    </div>
    <div style="background:#ffffff;border-radius:0 0 14px 14px;padding:28px">
      ${section("en")}
      <hr style="border:0;border-top:1px solid ${LINE};margin:28px 0">
      ${section("ar")}
    </div>
    <p style="margin:16px 8px 0;font-size:12px;line-height:1.5;color:${MUTED};text-align:center">${T.en.footer}<br><span dir="rtl" lang="ar">${T.ar.footer}</span></p>
  </div>
</body></html>`;

  const block = (lang: "en" | "ar") => {
    const t = T[lang];
    return [
      t.title,
      "",
      t.hello(r.name || ""),
      t.intro,
      saved ? `${t.saved}: ${saved}` : "",
      `- ${t.rows.offer}: ${lang === "ar" ? r.title_ar || r.title_en : r.title_en}`,
      `- ${t.rows.where}: ${[lang === "ar" ? r.partner_ar || r.partner_en : r.partner_en, lang === "ar" ? r.branch_ar || r.branch_en : r.branch_en].filter(Boolean).join(" · ")}`,
      `- ${t.rows.when}: ${qatar(r.redeemed_at, lang, true)}`,
      `- ${t.rows.reference}: ${reference}`,
      `- ${t.rows.again}: ${qatar(r.available_again_at, lang, false)}`,
      "",
      t.notYouText(r.support_email || "hello@tamelite.com"),
      "",
      t.regards,
      t.team,
    ]
      .filter((l) => l !== "")
      .join("\n");
  };

  return {
    to: r.email,
    subject: `${saved ? `You saved ${saved} · ` : ""}Offer redeemed: ${r.title_en} · تم استخدام العرض`,
    text: [block("en"), "", "---", "", block("ar")].join("\n"),
    html,
  };
}

/** Sends the receipt for this redemption (members without an email are skipped). Never throws. */
export async function sendRedemptionEmail(redemptionId: string) {
  try {
    const row = await queryOne<Row>(
      `SELECT m.email, COALESCE(m.name, r.member_name) AS name, COALESCE(m.card_number, r.card_number) AS card_number,
              r.offer_title_en AS title_en, r.offer_title_ar AS title_ar, COALESCE(p.name_en, r.partner_name) AS partner_en, p.name_ar AS partner_ar,
              COALESCE(b.name_en, r.branch_name) AS branch_en, b.name_ar AS branch_ar, r.original_price::text, r.offer_price::text, r.savings::text,
              r.currency, r.redeemed_at, r.available_again_at, r.source, (SELECT email FROM support_contact WHERE id = 1) AS support_email
       FROM offer_redemptions r JOIN members m ON m.id = r.member_id
       LEFT JOIN partners p ON p.id = r.partner_id LEFT JOIN partner_branches b ON b.id = r.branch_id
       WHERE r.id = $1 AND r.status = 'redeemed'`,
      [redemptionId],
    );
    if (!row?.email) return;
    await sendMail(redemptionEmail({ ...row, email: row.email }, redemptionId.slice(0, 8).toUpperCase()));
  } catch (error) {
    console.error("[partner-app] the redemption email wasn't sent:", (error as Error).message);
  }
}
