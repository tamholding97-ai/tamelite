"use client";

import { useFormatter, useTranslations } from "next-intl";
import { ArrowDownRight, ArrowUpRight, Building2, Clock, CreditCard, DollarSign, Users } from "lucide-react";
import { cn } from "@/lib/cn";

// Each card's tint follows the Figma design
const TONES = {
  teal: { card: "from-[#e1eef0]", label: "text-[#1c6f86]", icon: "bg-[#cfe3e8] text-[#1c6f86] ring-[#b4d4dc]" },
  amber: { card: "from-[#fbecd2]", label: "text-[#c47a0a]", icon: "bg-[#f7dfb0] text-[#c47a0a] ring-[#efcd8c]" },
  orange: { card: "from-[#fce4d3]", label: "text-[#d0621a]", icon: "bg-[#f9d4b9] text-[#d0621a] ring-[#f2bf98]" },
  purple: { card: "from-[#eee8f8]", label: "text-[#8b63c7]", icon: "bg-[#e2d8f4] text-[#8b63c7] ring-[#d1c1ee]" },
  green: { card: "from-[#e1f2e8]", label: "text-[#2c9459]", icon: "bg-[#cbead7] text-[#2c9459] ring-[#b1ddc2]" },
};

function KpiCard({ tone, icon: Icon, label, value, sub, trend, trendUp }) {
  const c = TONES[tone];
  const Arrow = trendUp ? ArrowUpRight : ArrowDownRight;
  return (
    <article
      className={cn(
        "relative flex min-h-[120px] flex-col rounded-[var(--radius-panel)] border border-line bg-linear-to-br to-surface to-70% p-4 shadow-[0_1px_2px_rgb(27_42_53/0.04)]",
        c.card,
      )}
    >
      <span className={cn("absolute end-4 top-4 grid size-10 place-items-center rounded-full ring-1", c.icon)} aria-hidden>
        <Icon className="size-[18px]" />
      </span>
      <p className={cn("pe-12 text-xs font-bold uppercase tracking-[0.04em]", c.label)}>{label}</p>
      <p className="mt-2 pe-10 text-[22px] font-extrabold leading-tight tabular-nums">{value}</p>
      <p className="text-xs text-muted">{sub}</p>
      <p className={cn("mt-auto flex items-center gap-1 pt-2 text-xs font-semibold", trendUp ? "text-success" : "text-danger")}>
        <Arrow className="size-3.5 rtl:-scale-x-100" aria-hidden />
        {trend}
      </p>
    </article>
  );
}

export function KpiCards({ kpis }) {
  const t = useTranslations();
  const format = useFormatter();
  const n = (v) => format.number(v);
  const signed = (v) => format.number(v, { signDisplay: "always" });
  const pct = (v, sign = false) =>
    format.number(v, { style: "percent", maximumFractionDigits: 1, signDisplay: sign ? "always" : "auto" });

  const now = new Date();
  const lastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const k = kpis;

  const cards = [
    {
      tone: "teal", icon: Users, label: t("overview.kpis.totalUsers.label"),
      value: n(k.totalUsers.value),
      sub: t("overview.kpis.totalUsers.sub", { pct: pct(k.totalUsers.changePct, true) }),
      trend: t("overview.kpis.thisMonth", { count: signed(k.totalUsers.delta) }),
      trendUp: k.totalUsers.delta >= 0,
    },
    {
      tone: "amber", icon: CreditCard, label: t("overview.kpis.activatedCards.label"),
      value: n(k.activatedCards.value),
      sub: t("overview.kpis.activatedCards.sub", { pct: pct(k.activatedCards.activationRate) }),
      trend: t("overview.kpis.thisMonth", { count: signed(k.activatedCards.delta) }),
      trendUp: k.activatedCards.delta >= 0,
    },
    {
      tone: "orange", icon: Building2, label: t("overview.kpis.partners.label"),
      value: n(k.partners.value),
      sub: t("overview.kpis.partners.sub"),
      trend: t("overview.kpis.thisMonth", { count: signed(k.partners.delta) }),
      trendUp: k.partners.delta >= 0,
    },
    {
      tone: "purple", icon: Clock, label: t("overview.kpis.waitingList.label"),
      value: n(k.waitingList.value),
      sub: t("overview.kpis.waitingList.sub"),
      trend: t("overview.kpis.waitingList.trend", { count: signed(k.waitingList.converted) }),
      trendUp: k.waitingList.converted >= 0,
    },
    {
      tone: "green", icon: DollarSign, label: t("overview.kpis.monthlyRevenue.label"),
      value: t("common.currency", { amount: n(k.monthlyRevenue.value) }),
      sub: format.dateTime(now, { month: "short", year: "numeric" }),
      trend: t("overview.kpis.monthlyRevenue.trend", {
        pct: pct(k.monthlyRevenue.changePct, true),
        month: format.dateTime(lastMonth, { month: "short" }),
      }),
      trendUp: k.monthlyRevenue.changePct >= 0,
    },
  ];

  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5">
      {cards.map((card) => (
        <KpiCard key={card.tone} {...card} />
      ))}
    </div>
  );
}
