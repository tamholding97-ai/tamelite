"use client";

import { useTranslations } from "next-intl";
import { cn } from "@/lib/cn";

export function BrandBadge({ className }) {
  return (
    <span
      aria-hidden
      className={cn(
        "grid size-10 shrink-0 place-items-center rounded-full bg-gold text-sm font-extrabold text-white shadow-[0_4px_12px_-4px_rgb(214_138_16/0.7)]",
        className,
      )}
    >
      TE
    </span>
  );
}

export function BrandMark({ className, inverted = false, compact = false }) {
  const t = useTranslations("brand");
  return (
    <span className={cn("inline-flex items-center gap-3", className)}>
      <BrandBadge />
      {!compact && (
        <span className="leading-tight">
          <span className={cn("block text-[15px] font-extrabold", inverted ? "text-white" : "text-ink")}>{t("name")}</span>
          <span className={cn("block text-xs", inverted ? "text-white/65" : "text-muted")}>{t("tagline")}</span>
        </span>
      )}
    </span>
  );
}
