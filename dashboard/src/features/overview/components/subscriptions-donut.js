"use client";

import { useFormatter, useTranslations } from "next-intl";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import { Panel } from "@/components/ui/panel";

const COLORS = { vip: "#11718c", premium: "#c8850e", free: "#cfd8e3", basic: "#cfd8e3" };
// For card types a super admin adds later
const EXTRA_COLORS = ["#8b63c7", "#2c9459", "#d0621a", "#1c6f86", "#c47a0a"];

export function SubscriptionsDonut({ data }) {
  const t = useTranslations("overview.subscriptions");
  const format = useFormatter();
  const rows = data.map((d, i) => ({
    ...d,
    label: d.name || (t.has(d.plan) ? t(d.plan) : d.plan),
    color: COLORS[d.plan] ?? EXTRA_COLORS[i % EXTRA_COLORS.length],
  }));

  return (
    <Panel className="flex flex-col p-5">
      <h2 className="text-[15px] font-bold">{t("title")}</h2>
      <p className="text-xs text-muted">{t("subtitle")}</p>

      <div className="mx-auto my-4 h-[180px] w-full max-w-[220px]">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={rows}
              dataKey="count"
              nameKey="label"
              innerRadius="68%"
              outerRadius="92%"
              startAngle={90}
              endAngle={-270}
              paddingAngle={1.5}
              stroke="none"
            >
              {rows.map((row) => (
                <Cell key={row.plan} fill={row.color} />
              ))}
            </Pie>
            <Tooltip
              formatter={(v, name) => [format.number(v), name]}
              contentStyle={{ borderRadius: 10, borderColor: "var(--color-line)", fontSize: 12 }}
            />
          </PieChart>
        </ResponsiveContainer>
      </div>

      <ul className="mt-auto flex flex-col gap-1.5 text-xs">
        {rows.map((row) => (
          <li key={row.plan} className="flex items-center gap-2">
            <span className="size-2.5 rounded-full" style={{ backgroundColor: row.color }} aria-hidden />
            <span className="text-muted">{row.label}</span>
            <span className="ms-auto font-bold tabular-nums">{format.number(row.count)}</span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
