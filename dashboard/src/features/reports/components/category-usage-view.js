"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { PageHeader } from "@/components/layout/page-header";
import { Field } from "@/components/ui/field";
import { Input, Select } from "@/components/ui/input";
import { Panel } from "@/components/ui/panel";
import { StatusTabs } from "@/components/ui/status-tabs";
import { todayIso } from "@/lib/membership";
import { CategoryUsageTab } from "./category-usage-tab";
import { MemberUsageTab } from "./member-usage-tab";

const PRESETS = ["7", "30", "90", "365", "custom"];

const daysAgo = (days) => {
  const d = new Date(`${todayIso()}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - (days - 1));
  return d.toISOString().slice(0, 10);
};

/**
 * Reports › Category Usage: how members use the categories in the app, for a period (default: the
 * last 30 days). By member: who uses what. By category: the tree with opens and members.
 */
export function CategoryUsageView() {
  const t = useTranslations("reports.usage");
  const [tab, setTab] = useState("members");
  const [preset, setPreset] = useState("30");
  const [custom, setCustom] = useState({ from: daysAgo(30), to: todayIso() });

  const period =
    preset === "custom"
      ? { dateFrom: custom.from || undefined, dateTo: custom.to || undefined }
      : { dateFrom: daysAgo(Number(preset)), dateTo: todayIso() };

  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />

      <div className="mb-4 flex flex-wrap items-end gap-3">
        <Field label={t("period")} htmlFor="usage-period">
          <Select id="usage-period" value={preset} onChange={(e) => setPreset(e.target.value)} className="w-auto min-w-44">
            {PRESETS.map((p) => (
              <option key={p} value={p}>
                {p === "custom" ? t("presets.custom") : t("presets.days", { count: Number(p) })}
              </option>
            ))}
          </Select>
        </Field>
        {preset === "custom" && (
          <>
            <Field label={t("from")} htmlFor="usage-from">
              <Input id="usage-from" type="date" value={custom.from} max={custom.to || undefined} onChange={(e) => setCustom((c) => ({ ...c, from: e.target.value }))} />
            </Field>
            <Field label={t("to")} htmlFor="usage-to">
              <Input id="usage-to" type="date" value={custom.to} min={custom.from || undefined} onChange={(e) => setCustom((c) => ({ ...c, to: e.target.value }))} />
            </Field>
          </>
        )}
      </div>

      <Panel>
        <div className="border-line border-b px-5 py-3">
          <StatusTabs
            label={t("title")}
            value={tab}
            onChange={setTab}
            options={[
              { value: "members", label: t("tabs.members"), tooltip: t("tabs.membersTip") },
              { value: "categories", label: t("tabs.categories"), tooltip: t("tabs.categoriesTip") },
            ]}
          />
        </div>
        {tab === "members" ? <MemberUsageTab period={period} /> : <CategoryUsageTab period={period} />}
      </Panel>
      <p className="text-muted mt-3 text-xs">{t("footnote")}</p>
    </>
  );
}
