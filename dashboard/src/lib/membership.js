// Membership periods, in the order forms offer them. Labels: messages membership.periods.<key>.
export const MEMBERSHIP_PERIODS = ["1_month", "3_months", "1_year", "lifetime"];

const MONTHS = { "1_month": 1, "3_months": 3, "1_year": 12 };

const toIso = (d) => d.toISOString().slice(0, 10);
const parse = (iso) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
};

/** Adds months like PostgreSQL does: 31 Jan + 1 month = 28/29 Feb (clamped to the month's end). */
function addMonths(date, months) {
  const target = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(date.getUTCDate(), lastDay));
  return target;
}

/**
 * The period a renewal would create, mirroring dashboard-api: it starts the day after the current
 * end date if that hasn't passed, otherwise today, and ends the day before the same date one
 * period later. `today` / `currentEnd` are YYYY-MM-DD. Returns { start, end } (end null = lifetime).
 */
export function nextPeriod(period, { today, currentEnd }) {
  const start = currentEnd && currentEnd >= today ? new Date(parse(currentEnd).getTime() + 86_400_000) : parse(today);
  if (period === "lifetime") return { start: toIso(start), end: null };
  const end = addMonths(start, MONTHS[period]);
  end.setUTCDate(end.getUTCDate() - 1);
  return { start: toIso(start), end: toIso(end) };
}

/** Today as YYYY-MM-DD in the browser's time zone. */
export function todayIso() {
  const now = new Date();
  return toIso(new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())));
}
