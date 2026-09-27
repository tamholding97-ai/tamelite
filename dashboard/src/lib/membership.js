// Membership periods are data (Administration -> Periods); a card type lists the ones it's offered
// for in `prices` ({ periodKey, periodName, months, price, discountPercent, finalPrice }).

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
 * period later. `months` is the period's length (null = never ends). `today` / `currentEnd` are
 * YYYY-MM-DD. Returns { start, end } (end null = no end date).
 */
export function nextPeriod(months, { today, currentEnd }) {
  const start = currentEnd && currentEnd >= today ? new Date(parse(currentEnd).getTime() + 86_400_000) : parse(today);
  if (!months) return { start: toIso(start), end: null };
  const end = addMonths(start, months);
  end.setUTCDate(end.getUTCDate() - 1);
  return { start: toIso(start), end: toIso(end) };
}

/** Today as YYYY-MM-DD in the browser's time zone. */
export function todayIso() {
  const now = new Date();
  return toIso(new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())));
}
