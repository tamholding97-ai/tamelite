"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Field } from "@/components/ui/field";
import { Input, Select } from "@/components/ui/input";
import { todayIso } from "@/lib/membership";

const PRESETS = ["7", "30", "90", "365", "custom"];

const daysAgo = (days) => {
  const d = new Date(`${todayIso()}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - (days - 1));
  return d.toISOString().slice(0, 10);
};

/**
 * A report's period: the last 7 / 30 / 90 / 365 days or two dates. `const [period, picker] = usePeriod("id")`:
 * period is { dateFrom, dateTo } for the API, picker the fields to show.
 */
export function usePeriod(id) {
  const t = useTranslations("reports.usage");
  const [preset, setPreset] = useState("30");
  const [custom, setCustom] = useState({ from: daysAgo(30), to: todayIso() });

  const period =
    preset === "custom"
      ? { dateFrom: custom.from || undefined, dateTo: custom.to || undefined }
      : { dateFrom: daysAgo(Number(preset)), dateTo: todayIso() };

  const picker = (
    <div className="mb-4 flex flex-wrap items-end gap-3">
      <Field label={t("period")} htmlFor={`${id}-period`}>
        <Select id={`${id}-period`} value={preset} onChange={(e) => setPreset(e.target.value)} className="w-auto min-w-44">
          {PRESETS.map((p) => (
            <option key={p} value={p}>
              {p === "custom" ? t("presets.custom") : t("presets.days", { count: Number(p) })}
            </option>
          ))}
        </Select>
      </Field>
      {preset === "custom" && (
        <>
          <Field label={t("from")} htmlFor={`${id}-from`}>
            <Input id={`${id}-from`} type="date" value={custom.from} max={custom.to || undefined} onChange={(e) => setCustom((c) => ({ ...c, from: e.target.value }))} />
          </Field>
          <Field label={t("to")} htmlFor={`${id}-to`}>
            <Input id={`${id}-to`} type="date" value={custom.to} min={custom.from || undefined} onChange={(e) => setCustom((c) => ({ ...c, to: e.target.value }))} />
          </Field>
        </>
      )}
    </div>
  );
  return [period, picker];
}
