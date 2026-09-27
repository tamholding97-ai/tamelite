import { formatDay } from "@/modules/membership/membership.emails";
import type { NotificationContent } from "./notifications.types";

// Text of the automatic notifications, in English and Arabic. `data.screen` tells the app where to go.

export function cardApproved(input: { cardEn: string; cardAr: string; cardNumber: string | null; endDate: string | null }): NotificationContent {
  const until = {
    en: input.endDate ? `, valid until ${formatDay(input.endDate, "en")}` : "",
    ar: input.endDate ? `، صالحة حتى ${formatDay(input.endDate, "ar")}` : "",
  };
  return {
    titleEn: `Your ${input.cardEn} card is ready`,
    titleAr: `بطاقتك ${input.cardAr} جاهزة`,
    bodyEn: `Your TAM Elite membership is active${input.cardNumber ? ` (card ${input.cardNumber})` : ""}${until.en}.`,
    bodyAr: `عضويتك في TAM Elite مفعّلة${input.cardNumber ? ` (رقم البطاقة ${input.cardNumber})` : ""}${until.ar}.`,
    data: { screen: "membership" },
  };
}

export function membershipRenewed(input: { endDate: string | null }): NotificationContent {
  return input.endDate
    ? {
        titleEn: "Membership renewed",
        titleAr: "تم تجديد العضوية",
        bodyEn: `Your TAM Elite membership is renewed until ${formatDay(input.endDate, "en")}.`,
        bodyAr: `تم تجديد عضويتك في TAM Elite حتى ${formatDay(input.endDate, "ar")}.`,
        data: { screen: "membership" },
      }
    : {
        titleEn: "Lifetime membership",
        titleAr: "عضوية مدى الحياة",
        bodyEn: "Your TAM Elite membership is now lifetime.",
        bodyAr: "أصبحت عضويتك في TAM Elite مدى الحياة.",
        data: { screen: "membership" },
      };
}

export function renewalReminder(input: { endDate: string; daysLeft: number; lastDay: boolean }): NotificationContent {
  const en = formatDay(input.endDate, "en");
  const ar = formatDay(input.endDate, "ar");
  return input.lastDay
    ? {
        titleEn: "Your membership ends today",
        titleAr: "تنتهي عضويتك اليوم",
        bodyEn: `Renew today to keep using your TAM Elite card after ${en}.`,
        bodyAr: `جدّد اليوم لتستمر في استخدام بطاقة TAM Elite بعد ${ar}.`,
        data: { screen: "membership" },
      }
    : {
        titleEn: "Time to renew",
        titleAr: "حان وقت التجديد",
        bodyEn: `Your TAM Elite membership ends on ${en}. Renew to keep your card active.`,
        bodyAr: `تنتهي عضويتك في TAM Elite في ${ar}. جدّد لتبقى بطاقتك فعّالة.`,
        data: { screen: "membership" },
      };
}

/** A paid membership ended and the member is back on the Free card. */
export function membershipEndedToFree(input: { endDate: string; cardEn: string | null; cardAr: string | null }): NotificationContent {
  const card = { en: input.cardEn ? `${input.cardEn} ` : "", ar: input.cardAr ? ` ${input.cardAr}` : "" };
  return {
    titleEn: `Your ${card.en}membership has ended`,
    titleAr: `انتهت عضويتك${card.ar}`,
    bodyEn: `Your ${card.en}membership ended on ${formatDay(input.endDate, "en")}. You're now on the Free card. Choose a membership in the app to get your benefits back.`,
    bodyAr: `انتهت عضويتك${card.ar} في ${formatDay(input.endDate, "ar")}. أنت الآن على البطاقة المجانية. اختر عضوية في التطبيق لاستعادة مزاياك.`,
    data: { screen: "membership" },
  };
}

export function membershipExpired(input: { endDate: string }): NotificationContent {
  return {
    titleEn: "Membership expired",
    titleAr: "انتهت العضوية",
    bodyEn: `Your TAM Elite membership ended on ${formatDay(input.endDate, "en")}. Renew to use your card again.`,
    bodyAr: `انتهت عضويتك في TAM Elite في ${formatDay(input.endDate, "ar")}. جدّد لتستخدم بطاقتك مجددًا.`,
    data: { screen: "membership" },
  };
}
