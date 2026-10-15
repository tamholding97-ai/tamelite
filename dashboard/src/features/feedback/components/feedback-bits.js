"use client";

import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/cn";

export const STATUSES = ["new", "in_progress", "waiting_member", "resolved", "closed"];
export const PRIORITIES = ["low", "normal", "high", "urgent"];
export const CATEGORIES = ["bug", "payment", "account", "card", "offer", "partner", "suggestion", "complaint", "other"];

const STATUS_TONE = { new: "brand", in_progress: "warning", waiting_member: "neutral", resolved: "success", closed: "neutral" };

export function StatusBadge({ status }) {
  const t = useTranslations("feedback.status");
  return (
    <Badge tone={STATUS_TONE[status]} dot>
      {t(status)}
    </Badge>
  );
}

export function PriorityBadge({ priority }) {
  const t = useTranslations("feedback.priority");
  if (priority === "normal") return <span className="text-muted text-[13px]">{t(priority)}</span>;
  return (
    <span
      className={cn(
        "inline-flex rounded-full px-2 py-0.5 text-xs font-semibold",
        priority === "urgent" && "bg-danger text-white",
        priority === "high" && "bg-danger-soft text-danger",
        priority === "low" && "text-muted bg-ink/6",
      )}
    >
      {t(priority)}
    </span>
  );
}
