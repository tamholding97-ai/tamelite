"use client";

import { useFormatter, useTranslations } from "next-intl";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/cn";
import { discounted } from "./plan-style";

const round2 = (n) => Math.round(n * 100) / 100;
const text = (n) => (Number.isFinite(n) ? String(round2(n)) : "");

/**
 * Prices per period in the card type form: offer the card for a period, its actual price, the
 * discount % and the discounted price. The discount % and the discounted price follow each other:
 * type either one. Rows are form values `prices.<i>` ({ periodKey, name, offered, price,
 * discountPercent, finalPrice }).
 */
export function PriceTable({ rows, register, setValue, errors, disabled }) {
  const t = useTranslations("cardTypes.pricing");
  const format = useFormatter();

  const numberOf = (i, field) => Number(rows[i]?.[field]);
  const opts = { shouldValidate: false, shouldDirty: true };

  // Price or discount % changed -> work out the discounted price
  const updateFinal = (i, price, percent) => {
    if (Number.isFinite(price) && Number.isFinite(percent)) setValue(`prices.${i}.finalPrice`, text(discounted(price, percent)), opts);
  };
  // Discounted price changed -> work out the discount %
  const updatePercent = (i, final) => {
    const price = numberOf(i, "price");
    if (!(price > 0) || !Number.isFinite(final)) return;
    setValue(`prices.${i}.discountPercent`, text(Math.min(100, Math.max(0, (1 - final / price) * 100))), opts);
  };

  if (rows.length === 0) return <p className="text-muted text-sm">{t("noPeriods")}</p>;

  return (
    <div className="border-line overflow-x-auto rounded-[var(--radius-control)] border">
      <table className="w-full min-w-[560px] text-sm">
        <thead className="bg-paper/70 text-muted text-xs">
          <tr>
            <th className="px-3 py-2 text-start font-semibold">{t("period")}</th>
            <th className="px-3 py-2 text-start font-semibold">{t("price")}</th>
            <th className="px-3 py-2 text-start font-semibold">{t("discount")}</th>
            <th className="px-3 py-2 text-start font-semibold">{t("finalPrice")}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => {
            const off = disabled || !row.offered;
            const rowError = errors?.[i];
            const saving = row.offered && Number(row.discountPercent) > 0 && Number(row.price) > 0;
            return (
              <tr key={row.periodKey} className={cn("border-line border-t align-top", off && "bg-paper/40")}>
                <td className="px-3 py-2.5">
                  <label className="flex items-center gap-2 font-medium">
                    <input
                      type="checkbox"
                      className="size-4 accent-[var(--color-brand)]"
                      disabled={disabled}
                      aria-label={t("offerLabel", { period: row.name })}
                      {...register(`prices.${i}.offered`)}
                    />
                    {row.name}
                  </label>
                  {saving && (
                    <p className="text-success mt-1 text-xs">
                      {t("youSave", { amount: format.number(round2(Number(row.price) - Number(row.finalPrice || 0))) })}
                    </p>
                  )}
                </td>
                <td className="px-3 py-2">
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    inputMode="decimal"
                    disabled={off}
                    aria-label={t("priceLabel", { period: row.name })}
                    aria-invalid={!!rowError?.price}
                    {...register(`prices.${i}.price`, { onChange: (e) => updateFinal(i, Number(e.target.value), numberOf(i, "discountPercent") || 0) })}
                  />
                  {rowError?.price && !off && <p className="text-danger mt-1 text-xs">{rowError.price.message}</p>}
                </td>
                <td className="px-3 py-2">
                  <div className="relative">
                    <Input
                      type="number"
                      min="0"
                      max="100"
                      step="0.01"
                      inputMode="decimal"
                      disabled={off}
                      className="pe-7"
                      aria-label={t("discountLabel", { period: row.name })}
                      aria-invalid={!!rowError?.discountPercent}
                      {...register(`prices.${i}.discountPercent`, {
                        onChange: (e) => updateFinal(i, numberOf(i, "price"), Number(e.target.value) || 0),
                      })}
                    />
                    <span className="text-muted pointer-events-none absolute inset-y-0 end-3 grid place-items-center text-xs">%</span>
                  </div>
                  {rowError?.discountPercent && !off && <p className="text-danger mt-1 text-xs">{rowError.discountPercent.message}</p>}
                </td>
                <td className="px-3 py-2">
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    inputMode="decimal"
                    disabled={off}
                    aria-label={t("finalPriceLabel", { period: row.name })}
                    aria-invalid={!!rowError?.finalPrice}
                    {...register(`prices.${i}.finalPrice`, { onChange: (e) => updatePercent(i, Number(e.target.value)) })}
                  />
                  {rowError?.finalPrice && !off && <p className="text-danger mt-1 text-xs">{rowError.finalPrice.message}</p>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
