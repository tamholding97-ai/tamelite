import type { Locale } from "@/config/constants";

// A branch's opening hours: 7 days (1 = Monday ... 7 = Sunday), each with its time ranges ("HH:MM";
// none = closed). A range that closes before it opens runs past midnight (18:00-02:00); 00:00-24:00
// is open all day. "Now" is the server's clock in Qatar time, never the phone's.

export type Slot = { opens: string; closes: string };
export type WeekHours = { day: number; slots: Slot[] }[];

const DAY_NAMES: Record<Locale, string[]> = {
  en: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"],
  ar: ["الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت", "الأحد"],
};
const TIME_ZONE = "Asia/Qatar";
const minutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** Today in Qatar (1 = Monday) and the minutes since midnight. */
function qatarNow(now = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", { timeZone: TIME_ZONE, weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  );
  const day = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(parts.weekday) + 1;
  return { day, minute: Number(parts.hour) * 60 + Number(parts.minute) };
}

/** Open right now? null when the hours aren't set. Counts last night's ranges that run past midnight. */
export function isOpenNow(hours: WeekHours | null, now = new Date()) {
  if (!hours) return null;
  const { day, minute } = qatarNow(now);
  const slotsOf = (d: number) => hours.find((h) => h.day === d)?.slots ?? [];
  for (const s of slotsOf(day)) {
    const from = minutes(s.opens);
    const to = minutes(s.closes);
    if (to > from ? minute >= from && minute < to : minute >= from) return true;
  }
  for (const s of slotsOf(day === 1 ? 7 : day - 1)) {
    const from = minutes(s.opens);
    const to = minutes(s.closes);
    if (to <= from && minute < to) return true;
  }
  return false;
}

/** The week as the app shows it: Monday first, day names in the member's language. null = not set. */
export function presentHours(hours: WeekHours | null, locale: Locale) {
  if (!hours) return null;
  const today = qatarNow().day;
  return [1, 2, 3, 4, 5, 6, 7].map((day) => {
    const slots = hours.find((h) => h.day === day)?.slots ?? [];
    return { day, name: DAY_NAMES[locale][day - 1], isToday: day === today, closed: slots.length === 0, slots };
  });
}
