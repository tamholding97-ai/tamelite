"use client";

import { useId, useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { BarChart3, ChevronDown } from "lucide-react";
import { Panel } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { Table, Td, Th } from "@/components/ui/table";
import { useRouter } from "@/i18n/navigation";
import { cn } from "@/lib/cn";
import { usePartnerPerformance } from "../hooks/use-partners";

/**
 * How the partner is doing (to show them, and to spot weak offers): the last 6 months' views in the app,
 * offers used and what members saved, and each offer's views, uses and conversion. A row opens the offer.
 * Folded away until opened with the arrow (and only loaded then).
 */
export function PartnerPerformance({ partnerId }) {
  const t = useTranslations("partners.performance");
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <Panel className="mt-5 overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-controls={id}
        className="hover:bg-paper/50 flex w-full cursor-pointer items-start justify-between gap-3 px-5 py-4 text-start"
      >
        <span>
          <span className="text-ink block text-[15px] font-semibold">{t("title")}</span>
          <span className="text-muted mt-0.5 block text-sm">{t("description")}</span>
        </span>
        <ChevronDown className={cn("text-muted mt-1 size-5 shrink-0 transition-transform", open && "rotate-180")} aria-hidden />
      </button>
      {open && (
        <div id={id} className="border-line border-t">
          <PerformanceBody partnerId={partnerId} />
        </div>
      )}
    </Panel>
  );
}

function PerformanceBody({ partnerId }) {
  const t = useTranslations("partners.performance");
  const format = useFormatter();
  const router = useRouter();
  const { data, isPending, isError } = usePartnerPerformance(partnerId);
  const n = (v) => format.number(v);
  const qar = (v) => format.number(v, { style: "currency", currency: "QAR", maximumFractionDigits: 0 });
  const pct = (part, whole) => (whole ? format.number(part / whole, { style: "percent", maximumFractionDigits: 1 }) : "—");

  if (isPending)
    return (
      <div className="grid h-32 place-items-center">
        <Spinner />
      </div>
    );
  if (isError) return null;

  const peak = Math.max(1, ...data.months.map((m) => m.views));
  const month = (key) => format.dateTime(new Date(`${key}-01T00:00:00`), { month: "short", year: "numeric" });

  return (
    <>
      <div className="grid gap-3 p-5 sm:grid-cols-4">
        {[
          [t("views"), n(data.totals.views)],
          [t("redemptions"), n(data.totals.redemptions)],
          [t("conversion"), pct(data.totals.redemptions, data.totals.views)],
          [t("savings"), qar(data.totals.savings)],
        ].map(([label, value]) => (
          <div key={label} className="border-line bg-surface rounded-xl border px-4 py-3">
            <p className="text-muted text-[12px] font-medium tracking-wide uppercase">{label}</p>
            <p className="text-ink mt-1 text-xl font-bold tabular-nums">{value}</p>
          </div>
        ))}
      </div>

      <div className="grid gap-5 px-5 pb-5 lg:grid-cols-2">
        <div>
          <h3 className="text-ink mb-2 text-sm font-semibold">{t("byMonth")}</h3>
          <Table>
            <thead>
              <tr>
                <Th>{t("month")}</Th>
                <Th>{t("views")}</Th>
                <Th className="text-end">{t("redemptions")}</Th>
                <Th className="text-end">{t("savings")}</Th>
              </tr>
            </thead>
            <tbody>
              {data.months.map((m) => (
                <tr key={m.month}>
                  <Td className="whitespace-nowrap">{month(m.month)}</Td>
                  <Td>
                    <span className="flex items-center gap-2">
                      <span className="bg-line/60 h-1.5 w-20 overflow-hidden rounded-full" aria-hidden>
                        <span className="bg-brand block h-full rounded-full" style={{ width: `${(m.views / peak) * 100}%` }} />
                      </span>
                      <span className="tabular-nums">{n(m.views)}</span>
                    </span>
                  </Td>
                  <Td className="text-end tabular-nums">{n(m.redemptions)}</Td>
                  <Td className="text-end tabular-nums">{qar(m.savings)}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </div>

        <div>
          <h3 className="text-ink mb-2 text-sm font-semibold">{t("byOffer")}</h3>
          {data.offers.length === 0 ? (
            <StateMessage icon={BarChart3} title={t("noOffers")} />
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th>{t("offer")}</Th>
                  <Th className="text-end">{t("views")}</Th>
                  <Th className="text-end">{t("redemptions")}</Th>
                  <Th className="text-end">{t("conversion")}</Th>
                </tr>
              </thead>
              <tbody>
                {data.offers.map((o) => (
                  <tr key={o.id} onClick={() => router.push(`/partners/${partnerId}/offers/${o.id}`)} className="hover:bg-paper/50 cursor-pointer">
                    <Td className="max-w-56 truncate font-medium" title={o.title}>
                      {o.title}
                      {!o.isActive && <span className="text-muted ms-1 text-[12px] font-normal">({t("inactive")})</span>}
                    </Td>
                    <Td className="text-end tabular-nums">{n(o.views)}</Td>
                    <Td className="text-end tabular-nums">{n(o.redemptions)}</Td>
                    <Td className="text-end tabular-nums">{pct(o.redemptions, o.views)}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </div>
      </div>
    </>
  );
}
