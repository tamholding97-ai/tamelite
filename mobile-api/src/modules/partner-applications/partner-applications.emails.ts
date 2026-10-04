import { escapeHtml, type Mail } from "@/lib/mailer";

// "We received your application": sent to the application's contact email right after it's sent
// from the app, in English and Arabic (like every member email).

export interface ApplicationMailInput {
  to: string;
  contactName: string;
  businessName: string;
  category: { en: string; ar: string };
  locationsCount: number;
  phone: string;
  reference: string;
  supportEmail: string;
}

const BRAND = "#0e4a5c";
const ACCENT = "#e08a1e";
const MUTED = "#5b6b7a";
const LINE = "#dde3ea";

const T = {
  en: {
    preheader: "Thank you for applying to partner with TAM Elite. Our team will be in touch soon.",
    title: "We've received your application",
    hello: (name: string) => `Hello ${name},`,
    thanks: (business: string) =>
      `Thank you for your interest in becoming a TAM Elite partner. We've received the application for <strong>${business}</strong> and it's now with our partnerships team.`,
    thanksText: (business: string) => `Thank you for your interest in becoming a TAM Elite partner. We've received the application for ${business} and it's now with our partnerships team.`,
    summary: "Your application",
    rows: { business: "Business", category: "Category", locations: "Locations", phone: "Contact number", reference: "Reference" },
    nextTitle: "What happens next",
    steps: [
      "Our partnerships team reviews your application.",
      "We contact you by phone or email to talk about the partnership and answer your questions.",
      "Once approved, we set up your business and offers so TAM Elite members can find you in the app.",
    ],
    note: "You can also follow the status of your application in the TAM Elite app.",
    questions: (email: string) => `Questions in the meantime? Write to us at <a href="mailto:${email}" style="color:${BRAND}">${email}</a>.`,
    questionsText: (email: string) => `Questions in the meantime? Write to us at ${email}.`,
    regards: "Kind regards,",
    team: "The TAM Elite Team",
    footer: "You're receiving this email because an application to become a TAM Elite partner was sent with this address.",
  },
  ar: {
    title: "استلمنا طلبك",
    hello: (name: string) => `مرحبًا ${name}،`,
    thanks: (business: string) =>
      `شكرًا لاهتمامك بأن تصبح شريكًا في TAM Elite. استلمنا طلب <strong>${business}</strong> وهو الآن لدى فريق الشراكات لدينا.`,
    thanksText: (business: string) => `شكرًا لاهتمامك بأن تصبح شريكًا في TAM Elite. استلمنا طلب ${business} وهو الآن لدى فريق الشراكات لدينا.`,
    summary: "تفاصيل طلبك",
    rows: { business: "النشاط التجاري", category: "الفئة", locations: "عدد الفروع", phone: "رقم التواصل", reference: "رقم المرجع" },
    nextTitle: "الخطوات التالية",
    steps: [
      "يراجع فريق الشراكات طلبك.",
      "نتواصل معك عبر الهاتف أو البريد الإلكتروني لمناقشة الشراكة والإجابة عن أسئلتك.",
      "بعد الموافقة، نُعدّ نشاطك التجاري وعروضك ليجدك أعضاء TAM Elite في التطبيق.",
    ],
    note: "يمكنك أيضًا متابعة حالة طلبك في تطبيق TAM Elite.",
    questions: (email: string) => `لديك أسئلة؟ راسلنا على <a href="mailto:${email}" style="color:${BRAND}" dir="ltr">${email}</a>.`,
    questionsText: (email: string) => `لديك أسئلة؟ راسلنا على ${email}.`,
    regards: "مع أطيب التحيات،",
    team: "فريق TAM Elite",
    footer: "تصلك هذه الرسالة لأن طلب شراكة مع TAM Elite أُرسل باستخدام هذا البريد.",
  },
};

export function applicationReceivedEmail(input: ApplicationMailInput): Mail {
  const e = {
    name: escapeHtml(input.contactName),
    business: escapeHtml(input.businessName),
    phone: escapeHtml(input.phone),
    email: escapeHtml(input.supportEmail),
    category: { en: escapeHtml(input.category.en), ar: escapeHtml(input.category.ar || input.category.en) },
  };
  // A short reference the team can find (the start of the application id)
  const reference = input.reference.slice(0, 8).toUpperCase();

  const section = (lang: "en" | "ar") => {
    const t = T[lang];
    const rtl = lang === "ar";
    const align = rtl ? "right" : "left";
    const row = (label: string, value: string, ltrValue = false) => `
          <tr>
            <td style="padding:8px 0;color:${MUTED};font-size:14px;width:42%;text-align:${align};vertical-align:top">${label}</td>
            <td style="padding:8px 0;font-size:14px;font-weight:bold;text-align:${align}"${ltrValue ? ' dir="ltr"' : ""}>${value}</td>
          </tr>`;
    const steps = t.steps
      .map(
        (s, i) => `
          <tr>
            <td style="width:34px;vertical-align:top;padding:6px 0">
              <div style="width:24px;height:24px;line-height:24px;border-radius:12px;background:${BRAND};color:#ffffff;font-size:13px;font-weight:bold;text-align:center">${i + 1}</div>
            </td>
            <td style="padding:8px 0;font-size:15px;line-height:1.5;text-align:${align}">${s}</td>
          </tr>`,
      )
      .join("");
    return `
    <div dir="${rtl ? "rtl" : "ltr"}" lang="${lang}" style="text-align:${align}">
      <h1 style="margin:0 0 16px;font-size:22px;color:${BRAND}">${t.title}</h1>
      <p style="margin:0 0 12px;font-size:15px">${t.hello(e.name)}</p>
      <p style="margin:0 0 20px;font-size:15px;line-height:1.6">${t.thanks(e.business)}</p>
      <div style="background:#f6f8fa;border:1px solid ${LINE};border-radius:12px;padding:12px 18px;margin:0 0 22px">
        <p style="margin:6px 0 4px;font-size:13px;font-weight:bold;letter-spacing:0.5px;color:${ACCENT};text-transform:uppercase">${t.summary}</p>
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse">
          ${row(t.rows.business, e.business)}
          ${row(t.rows.category, e.category[lang])}
          ${row(t.rows.locations, String(input.locationsCount))}
          ${row(t.rows.phone, e.phone, true)}
          ${row(t.rows.reference, reference, true)}
        </table>
      </div>
      <h2 style="margin:0 0 8px;font-size:17px;color:${BRAND}">${t.nextTitle}</h2>
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;margin:0 0 16px">${steps}
      </table>
      <p style="margin:0 0 8px;font-size:15px;line-height:1.6">${t.note}</p>
      <p style="margin:0 0 20px;font-size:15px;line-height:1.6">${t.questions(e.email)}</p>
      <p style="margin:0;font-size:15px">${t.regards}</p>
      <p style="margin:2px 0 0;font-size:15px;font-weight:bold">${t.team}</p>
    </div>`;
  };

  const html = `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:24px 12px;background:#eef2f5;font-family:Arial,Helvetica,sans-serif;color:#13232b">
  <div style="display:none;max-height:0;overflow:hidden">${T.en.preheader}</div>
  <div style="max-width:560px;margin:0 auto">
    <div style="background:${BRAND};border-radius:14px 14px 0 0;padding:22px 28px">
      <span style="display:inline-block;width:36px;height:36px;line-height:36px;border-radius:18px;background:${ACCENT};color:#ffffff;font-weight:bold;font-size:14px;text-align:center;vertical-align:middle">TE</span>
      <span style="color:#ffffff;font-size:18px;font-weight:bold;vertical-align:middle;margin-left:10px">TAM Elite</span>
      <span style="color:#bcd3da;font-size:13px;vertical-align:middle;margin-left:6px">· Partners</span>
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
      t.hello(input.contactName),
      "",
      t.thanksText(input.businessName),
      "",
      `${t.summary}:`,
      `- ${t.rows.business}: ${input.businessName}`,
      `- ${t.rows.category}: ${lang === "ar" ? input.category.ar || input.category.en : input.category.en}`,
      `- ${t.rows.locations}: ${input.locationsCount}`,
      `- ${t.rows.phone}: ${input.phone}`,
      `- ${t.rows.reference}: ${reference}`,
      "",
      `${t.nextTitle}:`,
      ...t.steps.map((s, i) => `${i + 1}. ${s}`),
      "",
      t.note,
      t.questionsText(input.supportEmail),
      "",
      t.regards,
      t.team,
    ].join("\n");
  };
  const text = [block("en"), "", "---", "", block("ar")].join("\n");

  return {
    to: input.to,
    subject: `We've received your partner application · استلمنا طلب الشراكة`,
    text,
    html,
  };
}
