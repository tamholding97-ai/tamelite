"use client";

import { useTranslations } from "next-intl";
import { cn } from "@/lib/cn";

const pill = "inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-bold";

const CARD_TYPE = {
  vip: "border-[#efd08f] bg-gold-soft text-warning",
  premium: "border-[#b5d8e0] bg-brand-soft text-brand-strong",
  basic: "border-line bg-paper text-muted",
};

const STATUS = {
  pending: "border-[#efd08f] bg-warning-soft text-warning",
  approved: "border-[#a8dcb9] bg-success-soft text-success",
  rejected: "border-[#f3b8ae] bg-danger-soft text-danger",
};

export function CardTypeBadge({ type }) {
  const t = useTranslations("cardRequests.types");
  return <span className={cn(pill, CARD_TYPE[type])}>{t(type)}</span>;
}

export function RequestStatusBadge({ status }) {
  const t = useTranslations("cardRequests.status");
  return <span className={cn(pill, STATUS[status])}>{t(status)}</span>;
}
