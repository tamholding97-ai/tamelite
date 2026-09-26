import nodemailer, { type Transporter } from "nodemailer";
import { env } from "@/config/env";

export interface Mail {
  to: string;
  subject: string;
  text: string;
  html: string;
}

/** `sent: false` never throws: callers decide what to tell the admin. */
export type MailResult = { sent: true } | { sent: false; reason: "not_configured" | "failed" | "no_email" };

let transporter: Transporter | null = null;

function getTransporter() {
  const { SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS } = env();
  if (!SMTP_HOST) return null;
  transporter ??= nodemailer.createTransport({
    host: SMTP_HOST,
    port: SMTP_PORT,
    secure: SMTP_SECURE,
    auth: SMTP_USER ? { user: SMTP_USER, pass: SMTP_PASS ?? "" } : undefined,
  });
  return transporter;
}

/** Whether outgoing email is set up (SMTP_HOST). */
export const isMailConfigured = () => Boolean(env().SMTP_HOST);

export async function sendMail(mail: Mail): Promise<MailResult> {
  const transport = getTransporter();
  if (!transport) {
    // Never log the body: it can contain a password
    console.warn(`[mail] SMTP_HOST not set; not sending "${mail.subject}" to ${mail.to}`);
    return { sent: false, reason: "not_configured" };
  }
  try {
    await transport.sendMail({ from: env().MAIL_FROM, ...mail });
    return { sent: true };
  } catch (error) {
    console.error(`[mail] sending "${mail.subject}" to ${mail.to} failed:`, (error as Error).message);
    return { sent: false, reason: "failed" };
  }
}

const HTML_ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

/** For putting user-entered text (names) into email HTML. */
export const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (c) => HTML_ESCAPES[c]);
