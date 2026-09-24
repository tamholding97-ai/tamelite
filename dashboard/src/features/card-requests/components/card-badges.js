"use client";

import { useTranslations } from "next-intl";
import { cn } from "@/lib/cn";

const pill = "inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-bold";

// Known card types get their design colour; ones a super admin adds later use the brand tint.
const CARD_TYPE = {
  vip: "border-[#efd08f] bg-gold-soft text-warning",
  premium: "border-[#b5d8e0] bg-brand-soft text-brand-strong",
  free: "border-line bg-paper text-muted",
  basic: "border-line bg-paper text-muted",
};
const CARD_TYPE_FALLBACK = "border-[#cfc3ea] bg-[#eee8f8] text-[#6f4fb0]";

const STATUS = {
  pending: "border-[#efd08f] bg-warning-soft text-warning",
  approved: "border-[#a8dcb9] bg-success-soft text-success",
  rejected: "border-[#f3b8ae] bg-danger-soft text-danger",
  deleted: "border-line bg-ink/5 text-muted line-through",
};

/** `name` is the localized name from the API; `type` is the card type key. */
export function CardTypeBadge({ type, name }) {
  const t = useTranslations("cardRequests.types");
  const label = name || (t.has(type) ? t(type) : type);
  return <span className={cn(pill, CARD_TYPE[type] ?? CARD_TYPE_FALLBACK)}>{label}</span>;
}

export function RequestStatusBadge({ status }) {
  const t = useTranslations("cardRequests.status");
  return <span className={cn(pill, STATUS[status])}>{t(status)}</span>;
}
