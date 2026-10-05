import { escapeHtml, type Mail } from "@/lib/mailer";

// "Welcome to TAM Elite": sent to the application's contact email when the super admin approves it,
// in English and Arabic (like the "We've received your application" email the app sends).

export interface ApprovedMailInput {
  to: string;
  contactName: string;
  businessName: string;
  category: { en: string; ar: string };
  partnerCode: string | null;
  approvedAt: Date;
  reference: string;
  supportEmail: string;
}

const BRAND = "#0e4a5c";
const ACCENT = "#e08a1e";
const MUTED = "#5b6b7a";
const LINE = "#dde3ea";

const qatarDate = (d: Date, lang: "en" | "ar") =>
  new Intl.DateTimeFormat(lang === "ar" ? "ar-QA" : "en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Qatar" }).format(d);

const T = {
  en: {
    preheader: "Your application is approved. Welcome to the TAM Elite partner network!",
    title: "Welcome to TAM Elite!",
    badge: "Application approved",
    hello: (name: string) => `Hello ${name},`,
    intro: (business: string) =>
      `Congratulations! Your application has been approved and <strong>${business}</strong> is now officially part of the TAM Elite partner network. We're delighted to have you with us.`,
    introText: (business: string) =>
      `Congratulations! Your application has been approved and ${business} is now officially part of the TAM Elite partner network. We're delighted to have you with us.`,
    summary: "Your partnership",
    rows: { business: "Business", category: "Category", code: "Partner code", approved: "Approved on", reference: "Application reference" },
    codeNote: "Keep your partner code: quote it whenever you contact us.",
    nextTitle: "What happens next",
    steps: [
      "Our partnerships team contacts you to set up your branches, logo and offers.",
      "We create your TAM Elite Partner app account so your staff can scan members' QR codes and redeem offers.",
      "Once everything is ready, your business goes live and TAM Elite members can find you in the app.",
    ],
    questions: (email: string) => `Questions? Write to us at <a href="mailto:${email}" style="color:${BRAND}">${email}</a>.`,
    questionsText: (email: string) => `Questions? Write to us at ${email}.`,
    regards: "Kind regards,",
    team: "The TAM Elite Team",
    footer: "You're receiving this email because an application to become a TAM Elite partner was sent with this address.",
  },
  ar: {
    title: "أهلًا بك في TAM Elite!",
    badge: "تمت الموافقة على الطلب",
    hello: (name: string) => `مرحبًا ${name}،`,
    intro: (business: string) =>
      `تهانينا! تمت الموافقة على طلبك وأصبح <strong>${business}</strong> رسميًا جزءًا من شبكة شركاء TAM Elite. يسعدنا انضمامك إلينا.`,
    introText: (business: string) => `تهانينا! تمت الموافقة على طلبك وأصبح ${business} رسميًا جزءًا من شبكة شركاء TAM Elite. يسعدنا انضمامك إلينا.`,
    summary: "تفاصيل الشراكة",
    rows: { business: "النشاط التجاري", category: "الفئة", code: "رمز الشريك", approved: "تاريخ الموافقة", reference: "رقم مرجع الطلب" },
    codeNote: "احتفظ برمز الشريك واذكره عند التواصل معنا.",
    nextTitle: "الخطوات التالية",
    steps: [
      "يتواصل معك فريق الشراكات لإعداد فروعك وشعارك وعروضك.",
      "ننشئ حسابك في تطبيق شركاء TAM Elite ليتمكن موظفوك من مسح رموز QR للأعضاء واستخدام العروض.",
      "عند اكتمال الإعداد، يظهر نشاطك التجاري ويجدك أعضاء TAM Elite في التطبيق.",
    ],
    questions: (email: string) => `لديك أسئلة؟ راسلنا على <a href="mailto:${email}" style="color:${BRAND}" dir="ltr">${email}</a>.`,
    questionsText: (email: string) => `لديك أسئلة؟ راسلنا على ${email}.`,
    regards: "مع أطيب التحيات،",
    team: "فريق TAM Elite",
    footer: "تصلك هذه الرسالة لأن طلب شراكة مع TAM Elite أُرسل باستخدام هذا البريد.",
  },
};

export function applicationApprovedEmail(input: ApprovedMailInput): Mail {
  const e = {
    name: escapeHtml(input.contactName),
    business: escapeHtml(input.businessName),
    email: escapeHtml(input.supportEmail),
    category: { en: escapeHtml(input.category.en), ar: escapeHtml(input.category.ar || input.category.en) },
  };
  // A short reference the team can find (the start of the application id), as in the received email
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
      <div style="display:inline-block;background:#e6f4ea;color:#1e7b3c;border-radius:20px;padding:5px 14px;font-size:13px;font-weight:bold;margin:0 0 14px">&#10003; ${t.badge}</div>
      <h1 style="margin:0 0 16px;font-size:22px;color:${BRAND}">${t.title}</h1>
      <p style="margin:0 0 12px;font-size:15px">${t.hello(e.name)}</p>
      <p style="margin:0 0 20px;font-size:15px;line-height:1.6">${t.intro(e.business)}</p>
      <div style="background:#f6f8fa;border:1px solid ${LINE};border-radius:12px;padding:12px 18px;margin:0 0 22px">
        <p style="margin:6px 0 4px;font-size:13px;font-weight:bold;letter-spacing:0.5px;color:${ACCENT};text-transform:uppercase">${t.summary}</p>
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse">
          ${row(t.rows.business, e.business)}
          ${row(t.rows.category, e.category[lang])}
          ${input.partnerCode ? row(t.rows.code, input.partnerCode, true) : ""}
          ${row(t.rows.approved, qatarDate(input.approvedAt, lang))}
          ${row(t.rows.reference, reference, true)}
        </table>
        ${input.partnerCode ? `<p style="margin:4px 0 6px;font-size:13px;color:${MUTED}">${t.codeNote}</p>` : ""}
      </div>
      <h2 style="margin:0 0 8px;font-size:17px;color:${BRAND}">${t.nextTitle}</h2>
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;margin:0 0 16px">${steps}
      </table>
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
      t.introText(input.businessName),
      "",
      `${t.summary}:`,
      `- ${t.rows.business}: ${input.businessName}`,
      `- ${t.rows.category}: ${lang === "ar" ? input.category.ar || input.category.en : input.category.en}`,
      ...(input.partnerCode ? [`- ${t.rows.code}: ${input.partnerCode}`] : []),
      `- ${t.rows.approved}: ${qatarDate(input.approvedAt, lang)}`,
      `- ${t.rows.reference}: ${reference}`,
      ...(input.partnerCode ? [t.codeNote] : []),
      "",
      `${t.nextTitle}:`,
      ...t.steps.map((s, i) => `${i + 1}. ${s}`),
      "",
      t.questionsText(input.supportEmail),
      "",
      t.regards,
      t.team,
    ].join("\n");
  };

  return {
    to: input.to,
    subject: `Welcome to TAM Elite: your partner application is approved · أهلًا بك في TAM Elite: تمت الموافقة على طلب الشراكة`,
    text: [block("en"), "", "---", "", block("ar")].join("\n"),
    html,
  };
}
