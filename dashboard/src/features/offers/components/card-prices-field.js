"use client";

import { useFormatter, useTranslations } from "next-intl";
import { Input, Select } from "@/components/ui/input";
import { Table, Td, Th } from "@/components/ui/table";

const round2 = (n) => Math.round(n * 100) / 100;
const PRICE = /^\d+(\.\d{1,2})?$/;

/**
 * The rows of the price table, one per card type (active ones, highest first, plus any inactive one
 * the offer already has). Each: { key, name, isActive, offered, kind: "percent" | "price", value }.
 */
export function cardPriceRows(cardTypes, offer) {
  const saved = new Map((offer?.cardPrices ?? []).map((p) => [p.cardType.key, p]));
  const rows = (cardTypes ?? [])
    .filter((c) => c.isActive || saved.has(c.key))
    .sort((a, b) => a.priority - b.priority)
    .map((c) => {
      const p = saved.get(c.key);
      const kind = p?.discountKind ?? "percent";
      const value = p ? (kind === "percent" ? p.discountPercent : p.offerPrice) : null;
      return { key: c.key, name: c.name, isActive: c.isActive, offered: offer ? Boolean(p) : true, kind, value: value === null || value === undefined ? "" : String(value) };
    });
  return rows;
}

/** What a row works out to against the original price: { price, percent } (null when it can't). */
export function workOut(row, original) {
  const base = original === "" ? null : Number(original);
  if (base === null || row.value === "" || !PRICE.test(row.value)) return null;
  const value = Number(row.value);
  if (row.kind === "percent") return value > 100 ? null : { percent: value, price: round2(base * (1 - value / 100)) };
  return value > base ? null : { price: value, percent: base > 0 ? round2((1 - value / base) * 100) : 0 };
}

/** The first problem with the rows (a translated message), or null. */
export function checkCardPrices(rows, original, t) {
  const offered = rows.filter((r) => r.offered);
  if (offered.length === 0) return t("offers.cardPrices.needOne");
  if (original === "") return null;
  for (const r of offered) {
    if (r.value === "") return t("offers.cardPrices.valueRequired", { card: r.name });
    if (!workOut(r, original)) return t(r.kind === "percent" ? "offers.cardPrices.percentInvalid" : "offers.cardPrices.priceInvalid", { card: r.name });
  }
  return null;
}

/** For the API: the offered card types with their discount. */
export function cardPricesPayload(rows, original) {
  return rows
    .filter((r) => r.offered)
    .map((r) => ({
      cardType: r.key,
      discountKind: r.kind,
      discountPercent: original !== "" && r.kind === "percent" && r.value !== "" ? Number(r.value) : null,
      offerPrice: original !== "" && r.kind === "price" && r.value !== "" ? Number(r.value) : null,
    }));
}

/**
 * The offer's price per card type: offered or not, the discount as a percent or as the price to pay,
 * and what it works out to. Without an original price only "offered" is asked.
 */
export function CardPricesField({ rows, onChange, original, error }) {
  const t = useTranslations("offers.cardPrices");
  const format = useFormatter();
  const qar = (n) => format.number(n, { style: "currency", currency: "QAR", maximumFractionDigits: 2 });
  const set = (key, patch) => onChange(rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const hasPrice = original !== "";

  return (
    <div className="flex flex-col gap-2">
      <div className="border-line overflow-x-auto rounded-xl border">
        <Table dense className="min-w-[560px]">
          <thead>
            <tr>
              <Th>{t("cardType")}</Th>
              <Th className="w-px text-center">{t("offered")}</Th>
              {hasPrice && (
                <>
                  <Th className="w-40">{t("discountAs")}</Th>
                  <Th className="w-32">{t("value")}</Th>
                  <Th className="text-end">{t("pays")}</Th>
                </>
              )}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const result = workOut(r, original);
              return (
                <tr key={r.key} className={r.offered ? undefined : "opacity-60"}>
                  <Td className="font-medium">
                    {r.name}
                    {!r.isActive && <span className="text-muted ms-1.5 text-[12px] font-normal">({t("inactive")})</span>}
                  </Td>
                  <Td className="text-center">
                    <input
                      type="checkbox"
                      className="size-4 accent-[var(--color-brand)]"
                      checked={r.offered}
                      onChange={(e) => set(r.key, { offered: e.target.checked })}
                      aria-label={t("offeredLabel", { card: r.name })}
                    />
                  </Td>
                  {hasPrice && (
                    <>
                      <Td>
                        <Select
                          value={r.kind}
                          disabled={!r.offered}
                          onChange={(e) => set(r.key, { kind: e.target.value, value: "" })}
                          aria-label={t("discountAsLabel", { card: r.name })}
                        >
                          <option value="percent">{t("percent")}</option>
                          <option value="price">{t("price")}</option>
                        </Select>
                      </Td>
                      <Td>
                        <div className="relative">
                          <Input
                            dir="ltr"
                            inputMode="decimal"
                            disabled={!r.offered}
                            value={r.value}
                            placeholder={r.kind === "percent" ? "20" : "80"}
                            onChange={(e) => set(r.key, { value: e.target.value.trim() })}
                            aria-label={t(r.kind === "percent" ? "percentLabel" : "priceLabel", { card: r.name })}
                            aria-invalid={r.offered && r.value !== "" && !result}
                            className="pe-10"
                          />
                          <span className="text-muted pointer-events-none absolute end-3 top-1/2 -translate-y-1/2 text-[13px]">{r.kind === "percent" ? "%" : "QAR"}</span>
                        </div>
                      </Td>
                      <Td className="text-end text-[13px] whitespace-nowrap">
                        {r.offered && result ? (
                          <>
                            <span className="text-ink font-semibold">{qar(result.price)}</span>
                            <span className="text-success ms-1.5">−{format.number(result.percent)}%</span>
                          </>
                        ) : (
                          <span className="text-muted">—</span>
                        )}
                      </Td>
                    </>
                  )}
                </tr>
              );
            })}
          </tbody>
        </Table>
      </div>
      {error && (
        <p role="alert" className="text-danger text-[13px]">
          {error}
        </p>
      )}
      <p className="text-muted text-[13px]">{t(hasPrice ? "hint" : "hintNoPrice")}</p>
    </div>
  );
}
