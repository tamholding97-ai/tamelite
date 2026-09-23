"use client";

import { useFormatter, useTranslations } from "next-intl";

function greetingKey(date) {
  const h = date.getHours();
  if (h < 12) return "morning";
  if (h < 18) return "afternoon";
  return "evening";
}

export function HeroBanner({ firstName, activeMembers, monthlyRevenue }) {
  const t = useTranslations();
  const format = useFormatter();
  const now = new Date();

  return (
    <section className="relative overflow-hidden rounded-[var(--radius-panel)] bg-linear-to-r from-[#0e5a73] to-brand-bright px-6 py-6 text-white sm:px-7">
      {/* soft light rings, as in the design */}
      <span className="pointer-events-none absolute -end-10 -top-16 size-64 rounded-full bg-white/[0.06]" aria-hidden />
      <span className="pointer-events-none absolute end-40 -bottom-24 size-56 rounded-full bg-white/[0.04]" aria-hidden />

      <div className="relative flex flex-wrap items-end justify-between gap-6">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.08em] text-white/70">{t("overview.hero.eyebrow")}</p>
          <h2 className="mt-1.5 text-[26px] font-extrabold leading-tight">
            {t(`overview.hero.greeting.${greetingKey(now)}`, { name: firstName })}
          </h2>
          <p className="mt-1 text-[13px] text-white/80">
            {t("overview.hero.subtitle", { period: format.dateTime(now, { month: "long", year: "numeric" }) })}
          </p>
        </div>

        <dl className="flex items-stretch gap-5 text-end">
          <div>
            <dt className="text-xs text-white/70">{t("overview.hero.activeMembers")}</dt>
            <dd className="text-xl font-extrabold tabular-nums">{format.number(activeMembers)}</dd>
          </div>
          <div className="w-px bg-white/25" aria-hidden />
          <div>
            <dt className="text-xs text-white/70">{t("overview.hero.monthlyRevenue")}</dt>
            <dd className="text-xl font-extrabold tabular-nums text-gold-bright">
              {t("common.currency", { amount: format.number(monthlyRevenue) })}
            </dd>
          </div>
        </dl>
      </div>
    </section>
  );
}
