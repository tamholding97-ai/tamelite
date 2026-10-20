import type { NextRequest } from "next/server";
import type { Locale } from "@/config/constants";

/** Language from `Accept-Language` (README: English and Arabic). Anything that isn't Arabic gets English. */
export function getLocale(req: NextRequest): Locale {
  const header = req.headers.get("accept-language") ?? "";
  return header.trim().toLowerCase().startsWith("ar") ? "ar" : "en";
}

/** Picks `<field>_<locale>` from a row, falling back to English. Clients never see the suffixed columns. */
export function localized(row: Record<string, unknown>, field: string, locale: Locale): string {
  return String(row[`${field}_${locale}`] ?? row[`${field}_en`] ?? "");
}
