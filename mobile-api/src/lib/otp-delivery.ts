import type { Locale } from "@/config/constants";
import { env } from "@/config/env";
import { AppError } from "./errors";
import { isMailConfigured, sendMail } from "./mailer";
import { otpEmail } from "@/modules/auth/auth.emails";

// Sends one-time codes by email (SMTP) or SMS. SMS goes through SMS_PROVIDER:
//   webhook : POST { to, message } as JSON to SMS_WEBHOOK_URL (Bearer SMS_WEBHOOK_TOKEN), so any
//             SMS gateway can be plugged in behind a small adapter
//   log     : development only; the code is written to the server log
// In development, a channel that isn't set up also falls back to the log, so the app can be built
// and tested without an SMS account. In production it answers OTP_DELIVERY_UNAVAILABLE instead.

export type OtpChannel = "email" | "sms";
export type OtpPurpose = "register" | "login" | "reset_password";

const isProduction = () => process.env.NODE_ENV === "production";

function smsProvider(): "webhook" | "log" | null {
  const { SMS_PROVIDER, SMS_WEBHOOK_URL } = env();
  if (SMS_PROVIDER === "webhook" && SMS_WEBHOOK_URL) return "webhook";
  if (!isProduction()) return "log";
  return null;
}

/** Whether codes can be sent on this channel right now (checked before anything is looked up). */
export function assertChannelAvailable(channel: OtpChannel) {
  const available = channel === "email" ? isMailConfigured() || !isProduction() : smsProvider() !== null;
  if (!available) {
    throw new AppError(
      "OTP_DELIVERY_UNAVAILABLE",
      channel === "email" ? "Codes can't be sent by email right now." : "Codes can't be sent by SMS right now. Use your email instead.",
    );
  }
}

const SMS_TEXT: Record<OtpPurpose, Record<Locale, (code: string, minutes: number) => string>> = {
  register: {
    en: (c, m) => `${c} is your TAM Elite verification code. It expires in ${m} minutes. Don't share it.`,
    ar: (c, m) => `${c} هو رمز التحقق الخاص بك في TAM Elite. صالح لمدة ${m} دقائق. لا تشاركه مع أحد.`,
  },
  login: {
    en: (c, m) => `${c} is your TAM Elite sign-in code. It expires in ${m} minutes. Don't share it.`,
    ar: (c, m) => `${c} هو رمز تسجيل الدخول في TAM Elite. صالح لمدة ${m} دقائق. لا تشاركه مع أحد.`,
  },
  reset_password: {
    en: (c, m) => `${c} is your TAM Elite password reset code. It expires in ${m} minutes. Don't share it.`,
    ar: (c, m) => `${c} هو رمز إعادة تعيين كلمة المرور في TAM Elite. صالح لمدة ${m} دقائق. لا تشاركه مع أحد.`,
  },
};

const failed = () => new AppError("OTP_DELIVERY_FAILED", "The code couldn't be sent. Please try again.");

export async function deliverOtp(input: {
  channel: OtpChannel;
  to: string;
  name: string | null;
  code: string;
  minutes: number;
  purpose: OtpPurpose;
  locale: Locale;
}) {
  const { channel, to, code, minutes, purpose, locale } = input;

  if (channel === "email") {
    if (!isMailConfigured()) {
      console.info(`[otp] (development, no SMTP) ${purpose} code for ${to}: ${code}`);
      return;
    }
    const result = await sendMail(otpEmail({ to, name: input.name, code, minutes, purpose }));
    if (!result.sent) throw failed();
    return;
  }

  const message = SMS_TEXT[purpose][locale](code, minutes);
  if (smsProvider() === "log") {
    console.info(`[otp] (development, no SMS provider) SMS to ${to}: ${message}`);
    return;
  }
  const { SMS_WEBHOOK_URL, SMS_WEBHOOK_TOKEN } = env();
  try {
    const res = await fetch(SMS_WEBHOOK_URL!, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(SMS_WEBHOOK_TOKEN ? { Authorization: `Bearer ${SMS_WEBHOOK_TOKEN}` } : {}) },
      body: JSON.stringify({ to, message }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      console.error(`[otp] SMS webhook answered ${res.status} for ${to}`);
      throw failed();
    }
  } catch (error) {
    if (error instanceof AppError) throw error;
    console.error(`[otp] SMS webhook failed for ${to}:`, (error as Error).message);
    throw failed();
  }
}

/** "mona@example.com" -> "mo***@example.com"; "+97455123344" -> "+974*****344". For "code sent to …". */
export function maskDestination(channel: OtpChannel, destination: string) {
  if (channel === "email") {
    const [user, domain] = destination.split("@");
    return `${user.slice(0, Math.min(2, user.length - 1))}***@${domain}`;
  }
  const digits = destination.replace(/^\+/, "");
  const visibleEnd = digits.slice(-3);
  const visibleStart = destination.startsWith("+") ? `+${digits.slice(0, 3)}` : digits.slice(0, 2);
  return `${visibleStart}${"*".repeat(Math.max(2, digits.length - visibleStart.replace("+", "").length - 3))}${visibleEnd}`;
}
