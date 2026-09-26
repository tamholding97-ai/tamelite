"use client";

import { useLocale, useTranslations } from "next-intl";
import { useEffect, useMemo, useState } from "react";
import { cn } from "@/lib/cn";
import { controlClass } from "./input";

// Country code + number. The form value stays one string ("+974 55123344"; "" when no number),
// which the API normalizes to "+97455123344". Qatar is the default.

const DEFAULT_COUNTRY = "QA";
// Shown first, in this order: Qatar, then the rest of the GCC
const TOP = ["QA", "SA", "AE", "KW", "BH", "OM"];

// ISO code -> dial code
const COUNTRIES = {
  QA: "974", SA: "966", AE: "971", KW: "965", BH: "973", OM: "968",
  AF: "93", AL: "355", DZ: "213", AR: "54", AM: "374", AU: "61", AT: "43", AZ: "994",
  BD: "880", BY: "375", BE: "32", BA: "387", BR: "55", BG: "359", CA: "1", CL: "56",
  CN: "86", CO: "57", HR: "385", CY: "357", CZ: "420", DK: "45", DJ: "253", EG: "20",
  ER: "291", EE: "372", ET: "251", FI: "358", FR: "33", GE: "995", DE: "49", GH: "233",
  GR: "30", HK: "852", HU: "36", IN: "91", ID: "62", IR: "98", IQ: "964", IE: "353",
  IT: "39", JP: "81", JO: "962", KZ: "7", KE: "254", KR: "82", KG: "996", LB: "961",
  LY: "218", LT: "370", LU: "352", MY: "60", MV: "960", MT: "356", MR: "222", MX: "52",
  MA: "212", NP: "977", NL: "31", NZ: "64", NG: "234", NO: "47", PK: "92", PS: "970",
  PH: "63", PL: "48", PT: "351", RO: "40", RU: "7", RW: "250", SN: "221", RS: "381",
  SG: "65", SK: "421", SI: "386", SO: "252", ZA: "27", ES: "34", LK: "94", SD: "249",
  SE: "46", CH: "41", SY: "963", TW: "886", TJ: "992", TZ: "255", TH: "66", TN: "216",
  TR: "90", TM: "993", UG: "256", UA: "380", GB: "44", US: "1", UZ: "998", VN: "84", YE: "967",
};
// When two countries share a code, this one is picked for a saved number
const PREFERRED = { 1: "US", 7: "RU" };

/** "+974 5512 3344" -> { country: "QA", number: "5512 3344" }. Unknown codes keep the whole value. */
export function splitPhone(value) {
  const raw = (value ?? "").trim();
  if (!raw) return { country: DEFAULT_COUNTRY, number: "" };
  if (!raw.startsWith("+") && !raw.startsWith("00")) return { country: DEFAULT_COUNTRY, number: raw };
  const digits = raw.replace(/^00/, "").replace(/[^\d]/g, "");
  for (const length of [3, 2, 1]) {
    const dial = digits.slice(0, length);
    const matches = Object.keys(COUNTRIES).filter((code) => COUNTRIES[code] === dial);
    if (matches.length) {
      const country = PREFERRED[dial] ?? matches[0];
      // Keep the number part as typed, minus the code
      const rest = raw.replace(/^(\+|00)\s*/, "").replace(new RegExp(`^${dial}[\\s-]*`), "");
      return { country, number: rest };
    }
  }
  return { country: DEFAULT_COUNTRY, number: raw };
}

const joinPhone = (country, number) => (number.trim() ? `+${COUNTRIES[country]} ${number.trim()}` : "");

/**
 * A controlled phone field (use with react-hook-form's Controller). `id` goes on the number box so
 * the field's label points at it.
 */
export function PhoneInput({ id, value, onChange, onBlur, invalid, disabled, placeholder = "5555 1234" }) {
  const t = useTranslations("phoneInput");
  const locale = useLocale();
  const [parts, setParts] = useState(() => splitPhone(value));

  // Follow outside changes (form reset, editing another record)
  useEffect(() => {
    if (joinPhone(parts.country, parts.number) !== (value ?? "")) setParts(splitPhone(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the form value changes
  }, [value]);

  const options = useMemo(() => {
    let names;
    try {
      names = new Intl.DisplayNames([locale], { type: "region" });
    } catch {
      names = { of: (code) => code };
    }
    const label = (code) => `+${COUNTRIES[code]} · ${names.of(code) ?? code}`;
    const rest = Object.keys(COUNTRIES)
      .filter((code) => !TOP.includes(code))
      .sort((a, b) => (names.of(a) ?? a).localeCompare(names.of(b) ?? b, locale));
    return { top: TOP.map((code) => [code, label(code)]), rest: rest.map((code) => [code, label(code)]) };
  }, [locale]);

  const update = (next) => {
    setParts(next);
    onChange(joinPhone(next.country, next.number));
  };

  const onNumber = (event) => {
    const typed = event.target.value;
    // A pasted full number ("+971 50…" / "00971…") switches the country
    if (/^\s*(\+|00)/.test(typed)) {
      const split = splitPhone(typed);
      return update(split);
    }
    update({ ...parts, number: typed });
  };

  return (
    <div dir="ltr" className="flex gap-2">
      <select
        aria-label={t("countryCode")}
        title={t("countryCode")}
        className={cn(controlClass, "w-40 shrink-0 cursor-pointer truncate pe-7")}
        value={parts.country}
        onChange={(event) => update({ ...parts, country: event.target.value })}
        onBlur={onBlur}
        disabled={disabled}
        aria-invalid={invalid || undefined}
      >
        {options.top.map(([code, label]) => (
          <option key={code} value={code}>
            {label}
          </option>
        ))}
        <option disabled>──────────</option>
        {options.rest.map(([code, label]) => (
          <option key={code} value={code}>
            {label}
          </option>
        ))}
      </select>
      <input
        id={id}
        type="tel"
        inputMode="tel"
        autoComplete="off"
        className={controlClass}
        placeholder={placeholder}
        value={parts.number}
        onChange={onNumber}
        onBlur={onBlur}
        disabled={disabled}
        aria-invalid={invalid || undefined}
      />
    </div>
  );
}
