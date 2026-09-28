"use client";

import { useFormatter, useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";

/** Who can open a category: "All plans", or the plans (brand colour when narrowed here). */
export function PlansCell({ category, planCount }) {
  const t = useTranslations("categories");
  if (category.plans.length === 0) return <span className="text-danger text-[13px]">{t("noPlans")}</span>;
  if (category.plans.length === planCount && !category.restricted) return <span className="text-muted text-[13px]">{t("allPlans")}</span>;
  return (
    <div className="flex flex-wrap items-center gap-1">
      {category.plans.map((p) => (
        <Badge key={p.key} tone={category.restricted ? "brand" : "neutral"}>
          {p.name}
        </Badge>
      ))}
      {!category.restricted && category.depth > 0 && <span className="text-muted text-xs">{t("inherited")}</span>}
    </div>
  );
}

/** Opens in the last 30 days, and by how many members. */
export function UsageCell({ category }) {
  const t = useTranslations("categories");
  const format = useFormatter();
  return (
    <>
      <p>{format.number(category.usage30d.opens)}</p>
      <p className="text-muted text-xs">{t("members", { count: category.usage30d.members })}</p>
    </>
  );
}

/** Every category under `id`, at any depth. */
export function descendants(id, items) {
  const out = [];
  const walk = (parentId) => {
    for (const item of items.filter((i) => i.parentId === parentId)) {
      out.push(item);
      walk(item.id);
    }
  };
  walk(id);
  return out;
}
