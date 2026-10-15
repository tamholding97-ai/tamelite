import { escapeHtml, type Mail } from "@/lib/mailer";

// "We've got your message": sent to the member right after they open a support ticket from the app,
// in English and Arabic (like every member email). Replies come in the app (and by email).

export interface ReceivedMailInput {
  to: string;
  name: string;
  ticket: string;
  subject: string;
  category: { en: string; ar: string };
  supportEmail: string;
}

const BRAND = "#0e4a5c";
const ACCENT = "#e08a1e";
const MUTED = "#5b6b7a";
const LINE = "#dde3ea";

const T = {
  en: {
    preheader: "Thank you for getting in touch. Our support team will reply in the app.",
    title: "We've got your message",
    hello: (name: string) => `Hello ${name},`,
    thanks: "Thank you for getting in touch. Our support team has your message and will reply as soon as possible.",
    summary: "Your message",
    rows: { ticket: "Reference", subject: "Subject", category: "Topic" },
    where: "You'll see our reply in the TAM Elite app under Help & Support → My messages, and we'll also send you a notification and an email.",
    more: "To add details or a screenshot, open the message in the app and write to us there.",
    regards: "Kind regards,",
    team: "The TAM Elite Team",
    footer: "You're receiving this email because you sent a message to TAM Elite support from the app.",
  },
  ar: {
    title: "استلمنا رسالتك",
    hello: (name: string) => `مرحبًا ${name}،`,
    thanks: "شكرًا لتواصلك معنا. وصلت رسالتك إلى فريق الدعم وسنرد عليك في أقرب وقت.",
    summary: "رسالتك",
    rows: { ticket: "رقم المرجع", subject: "الموضوع", category: "النوع" },
    where: "ستجد ردنا في تطبيق TAM Elite ضمن المساعدة والدعم ← رسائلي، وسنرسل لك أيضًا إشعارًا وبريدًا إلكترونيًا.",
    more: "لإضافة تفاصيل أو لقطة شاشة، افتح الرسالة في التطبيق واكتب لنا هناك.",
    regards: "مع أطيب التحيات،",
    team: "فريق TAM Elite",
    footer: "تصلك هذه الرسالة لأنك أرسلت رسالة إلى دعم TAM Elite من التطبيق.",
  },
};

export function ticketReceivedEmail(input: ReceivedMailInput): Mail {
  const e = { name: escapeHtml(input.name), subject: escapeHtml(input.subject), category: { en: escapeHtml(input.category.en), ar: escapeHtml(input.category.ar) } };

  const section = (lang: "en" | "ar") => {
    const t = T[lang];
    const rtl = lang === "ar";
    const align = rtl ? "right" : "left";
    const row = (label: string, value: string, ltrValue = false) => `
          <tr>
            <td style="padding:8px 0;color:${MUTED};font-size:14px;width:36%;text-align:${align};vertical-align:top">${label}</td>
            <td style="padding:8px 0;font-size:14px;font-weight:bold;text-align:${align}"${ltrValue ? ' dir="ltr"' : ""}>${value}</td>
          </tr>`;
    return `
    <div dir="${rtl ? "rtl" : "ltr"}" lang="${lang}" style="text-align:${align}">
      <h1 style="margin:0 0 16px;font-size:22px;color:${BRAND}">${t.title}</h1>
      <p style="margin:0 0 12px;font-size:15px">${t.hello(e.name)}</p>
      <p style="margin:0 0 20px;font-size:15px;line-height:1.6">${t.thanks}</p>
      <div style="background:#f6f8fa;border:1px solid ${LINE};border-radius:12px;padding:12px 18px;margin:0 0 22px">
        <p style="margin:6px 0 4px;font-size:13px;font-weight:bold;letter-spacing:0.5px;color:${ACCENT};text-transform:uppercase">${t.summary}</p>
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse">
          ${row(t.rows.ticket, input.ticket, true)}
          ${row(t.rows.subject, e.subject)}
          ${row(t.rows.category, e.category[lang])}
        </table>
      </div>
      <p style="margin:0 0 8px;font-size:15px;line-height:1.6">${t.where}</p>
      <p style="margin:0 0 20px;font-size:15px;line-height:1.6">${t.more}</p>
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
      <span style="color:#bcd3da;font-size:13px;vertical-align:middle;margin-left:6px">· Support</span>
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
      t.hello(input.name),
      "",
      t.thanks,
      "",
      `${t.summary}:`,
      `- ${t.rows.ticket}: ${input.ticket}`,
      `- ${t.rows.subject}: ${input.subject}`,
      `- ${t.rows.category}: ${input.category[lang]}`,
      "",
      t.where,
      t.more,
      "",
      t.regards,
      t.team,
    ].join("\n");
  };
  return {
    to: input.to,
    subject: `${input.ticket} · We've got your message · استلمنا رسالتك`,
    text: [block("en"), "", "---", "", block("ar")].join("\n"),
    html,
  };
}
