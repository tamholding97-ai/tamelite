"use client";

import { useFormatter, useTranslations } from "next-intl";
import { Clock, Copy, Plus, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/cn";

const MAX_PHONES = 5;
const MAX_SLOTS = 4;
const DAYS = [1, 2, 3, 4, 5, 6, 7];
const ALL_DAY = { opens: "00:00", closes: "24:00" };
export const isAllDay = (slots) => slots.length === 1 && slots[0].opens === "00:00" && slots[0].closes === "24:00";

/** A day name in the dashboard's language (1 = Monday). */
export function useDayName() {
  const format = useFormatter();
  // 1 January 2024 was a Monday
  return (day, width = "long") => format.dateTime(new Date(2024, 0, day), { weekday: width });
}

/** Up to 5 phone numbers; the first is the main one. `value`: string[] (at least one box shown). */
export function PhonesField({ value, onChange, error }) {
  const t = useTranslations("partners.branches");
  const list = value.length ? value : [""];
  const set = (i, v) => onChange(list.map((p, j) => (j === i ? v : p)));
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="text-ink mb-1 text-sm font-medium">{t("phones")}</legend>
      {list.map((phone, i) => (
        <div key={i} className="flex items-center gap-2">
          <Input
            dir="ltr"
            inputMode="tel"
            value={phone}
            onChange={(e) => set(i, e.target.value)}
            placeholder="+974 4444 0000"
            aria-label={t("phoneNumber", { n: i + 1 })}
            aria-invalid={Boolean(error)}
          />
          {i === 0 ? (
            <span className="bg-brand-soft/60 text-brand-strong shrink-0 rounded-full px-2 py-0.5 text-xs font-medium">{t("mainPhone")}</span>
          ) : (
            <Button variant="ghost" size="icon" onClick={() => onChange(list.filter((_, j) => j !== i))} aria-label={t("removePhone", { n: i + 1 })}>
              <X className="size-4" />
            </Button>
          )}
        </div>
      ))}
      {list.length < MAX_PHONES && (
        <Button variant="ghost" size="sm" className="self-start" onClick={() => onChange([...list, ""])}>
          <Plus className="size-3.5" aria-hidden />
          {t("addPhone")}
        </Button>
      )}
      {error ? (
        <p role="alert" className="text-danger text-[13px]">
          {error}
        </p>
      ) : (
        <p className="text-muted text-[13px]">{t("phonesHint")}</p>
      )}
    </fieldset>
  );
}

/**
 * Opening hours for each day, Monday to Sunday: closed, open 24 hours, or one or more time ranges
 * (a range closing before it opens runs past midnight). `value`: null (not set) or 7 days.
 * `required`: they can't be left unset (a button sets a first week to adjust).
 */
export function HoursField({ value, onChange, error, required = false }) {
  const t = useTranslations("partners.branches.hours");
  const dayName = useDayName();
  const week = value ?? [];
  const daySlots = (day) => week.find((d) => d.day === day)?.slots ?? [];
  const setDay = (day, slots) => onChange(DAYS.map((d) => ({ day: d, slots: d === day ? slots : daySlots(d) })));
  const setSlot = (day, i, key, v) =>
    setDay(
      day,
      daySlots(day).map((s, j) => (j === i ? { ...s, [key]: v } : s)),
    );

  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="text-ink mb-1 text-sm font-medium">
        {t("title")}
        {required && (
          <span className="text-danger" aria-hidden>
            {" "}
            *
          </span>
        )}
      </legend>
      {required ? (
        value === null && (
          <div className="border-line bg-paper/60 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-dashed px-3 py-2.5">
            <p className="text-muted text-[13px]">{t("requiredHint")}</p>
            <Button variant="secondary" size="sm" onClick={() => onChange(DAYS.map((day) => ({ day, slots: [{ opens: "09:00", closes: "22:00" }] })))}>
              {t("setNow")}
            </Button>
          </div>
        )
      ) : (
        <label className="flex items-center gap-2.5 text-sm">
          <input
            type="checkbox"
            className="size-4 accent-[var(--color-brand)]"
            checked={value !== null}
            onChange={(e) => onChange(e.target.checked ? DAYS.map((day) => ({ day, slots: [{ opens: "09:00", closes: "22:00" }] })) : null)}
          />
          {t("set")}
        </label>
      )}
      {value === null ? (
        !required && <p className="text-muted text-[13px]">{t("notSet")}</p>
      ) : (
        <>
          <Button
            variant="ghost"
            size="sm"
            className="-mt-1 self-end"
            onClick={() => onChange(DAYS.map((d) => ({ day: d, slots: daySlots(1).map((s) => ({ ...s })) })))}
          >
            <Copy className="size-3.5" aria-hidden />
            {t("copyToAll")}
          </Button>
          <div className="border-line divide-line divide-y rounded-lg border">
            {DAYS.map((day) => {
              const slots = daySlots(day);
              const open = slots.length > 0;
              const allDay = isAllDay(slots);
              return (
                <div key={day} className={cn("flex flex-wrap items-start gap-x-4 gap-y-2 px-3 py-2.5", !open && "bg-paper/50")}>
                  <span className="text-ink w-24 shrink-0 pt-2 text-sm font-medium">{dayName(day)}</span>
                  <div className="flex flex-wrap items-center gap-3 pt-1.5 text-sm">
                    <label className="flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        className="size-4 accent-[var(--color-brand)]"
                        checked={open}
                        onChange={(e) => setDay(day, e.target.checked ? [{ opens: "09:00", closes: "22:00" }] : [])}
                      />
                      {open ? t("open") : t("closed")}
                    </label>
                    {open && (
                      <label className="flex items-center gap-1.5">
                        <input
                          type="checkbox"
                          className="size-4 accent-[var(--color-brand)]"
                          checked={allDay}
                          onChange={(e) => setDay(day, e.target.checked ? [ALL_DAY] : [{ opens: "09:00", closes: "22:00" }])}
                        />
                        {t("allDay")}
                      </label>
                    )}
                  </div>
                  {open && !allDay && (
                    <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                      {slots.map((s, i) => (
                        <div key={i} className="flex flex-wrap items-center gap-2" dir="ltr">
                          <Input
                            type="time"
                            className="w-32"
                            value={s.opens}
                            onChange={(e) => setSlot(day, i, "opens", e.target.value)}
                            aria-label={t("opens", { day: dayName(day) })}
                          />
                          <span className="text-muted">–</span>
                          <Input
                            type="time"
                            className="w-32"
                            value={s.closes === "24:00" ? "00:00" : s.closes}
                            onChange={(e) => setSlot(day, i, "closes", e.target.value)}
                            aria-label={t("closes", { day: dayName(day) })}
                          />
                          {s.closes <= s.opens && s.closes !== "24:00" && <span className="text-muted text-xs">{t("nextDay")}</span>}
                          {slots.length > 1 && (
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() =>
                                setDay(
                                  day,
                                  slots.filter((_, j) => j !== i),
                                )
                              }
                              aria-label={t("removeRange")}
                            >
                              <X className="size-4" />
                            </Button>
                          )}
                        </div>
                      ))}
                      <div className="flex flex-wrap gap-1">
                        {slots.length < MAX_SLOTS && (
                          <Button variant="ghost" size="sm" onClick={() => setDay(day, [...slots, { opens: "18:00", closes: "23:00" }])}>
                            <Plus className="size-3.5" aria-hidden />
                            {t("addRange")}
                          </Button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}
      {error && (
        <p role="alert" className="text-danger text-[13px]">
          {error}
        </p>
      )}
    </fieldset>
  );
}

/** Problems the API would refuse, found before saving (or null). */
export function checkHours(value, t) {
  if (!value) return null;
  for (const d of value) {
    for (const s of d.slots) {
      if (!s.opens || !s.closes) return t("partners.branches.hours.missingTime");
      if (s.opens === s.closes) return t("partners.branches.hours.sameTime");
    }
  }
  return null;
}

/** The week as a list (today highlighted), for reading. `today` and `openNow` come from the API (server clock). */
export function WeekHours({ hours, today, openNow }) {
  const t = useTranslations("partners.branches.hours");
  const dayName = useDayName();
  if (!hours) return <p className="text-muted text-sm">{t("notSet")}</p>;
  return (
    <div>
      <div className="mb-2 flex items-center gap-2">
        <Clock className="text-muted size-4" aria-hidden />
        <h2 className="text-ink text-sm font-semibold">{t("title")}</h2>
        {openNow !== null && (
          <Badge tone={openNow ? "success" : "neutral"} dot>
            {openNow ? t("openNow") : t("closedNow")}
          </Badge>
        )}
      </div>
      <dl className="border-line divide-line divide-y rounded-lg border text-sm">
        {DAYS.map((day) => {
          const slots = hours.find((d) => d.day === day)?.slots ?? [];
          const isToday = day === today;
          return (
            <div key={day} className={cn("flex justify-between gap-4 px-3 py-1.5", isToday && "bg-brand-soft/40 font-medium")}>
              <dt className="text-ink">
                {dayName(day)}
                {isToday && <span className="text-brand ms-2 text-xs">{t("today")}</span>}
              </dt>
              <dd className={cn("text-end", slots.length === 0 ? "text-muted" : "text-ink/80")} dir="ltr">
                {slots.length === 0
                  ? t("closed")
                  : isAllDay(slots)
                    ? t("allDay")
                    : slots.map((s) => `${s.opens}–${s.closes === "24:00" ? "00:00" : s.closes}`).join(", ")}
              </dd>
            </div>
          );
        })}
      </dl>
    </div>
  );
}
