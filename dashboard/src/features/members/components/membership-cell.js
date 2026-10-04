"use client";

import { useFormatter, useTranslations } from "next-intl";
import { cn } from "@/lib/cn";
import { usePeriodName } from "@/features/periods/hooks/use-periods";

// Start / end are calendar days (YYYY-MM-DD): format them in UTC so no time zone shifts the day
const dayFormat = { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" };
const toDate = (iso) => new Date(`${iso}T00:00:00Z`);

/** Membership column: the period and when it started. */
export function MembershipCell({ member }) {
  const t = useTranslations("membership");
  const format = useFormatter();
  const periodName = usePeriodName();
  const { membershipPeriod: period, membershipStart: start } = member;

  if (!period) return <span className="whitespace-nowrap text-[13px] text-muted">{t("none")}</span>;
  return (
    <div className="text-[13px] leading-snug">
      <p className="font-medium">{periodName(period)}</p>
      <p className="whitespace-nowrap text-muted">{t("since", { start: format.dateTime(toDate(start), dayFormat) })}</p>
      {member.membershipNote && (
        <p className="text-warning max-w-56 truncate text-xs" title={member.membershipNote}>
          {member.membershipNote}
        </p>
      )}
    </div>
  );
}

/**
 * End date column: the last valid day, and under it how long is left (highlighted in the last
 * 15 days), "Ends today", or "Ended" once it has passed / the member is expired.
 */
export function EndDateCell({ member }) {
  const t = useTranslations("membership");
  const format = useFormatter();
  const { membershipPeriod: period, membershipEnd: end, daysLeft, status } = member;

  if (!period) return <span className="text-[13px] text-muted">—</span>;
  if (!end) return <span className="whitespace-nowrap text-[13px] text-muted">{t(period === "none" ? "noExpiry" : "noEnd")}</span>;

  const ended = status === "expired" || daysLeft < 0;
  const note = ended
    ? { text: t("ended"), tone: "text-danger font-semibold" }
    : status === "deactivated"
      ? null
      : daysLeft === 0
        ? { text: t("endsToday"), tone: "text-danger font-semibold" }
        : { text: t("daysLeft", { count: daysLeft }), tone: daysLeft <= 15 ? "text-warning font-semibold" : "text-muted" };

  return (
    <div className="text-[13px] leading-snug">
      <time dateTime={end} className={cn("whitespace-nowrap font-medium", ended && "text-danger")}>
        {format.dateTime(toDate(end), dayFormat)}
      </time>
      {note && <p className={cn("text-xs", note.tone)}>{note.text}</p>}
    </div>
  );
}
