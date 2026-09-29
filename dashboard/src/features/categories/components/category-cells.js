"use client";

import { useFormatter, useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { CategoryIcon } from "@/components/ui/category-icon";
import { cn } from "@/lib/cn";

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

/** The category's picture (if any) with its icon on top, like the cards in the app. */
export function CategoryTile({ category, className }) {
  const picture = category.cover?.urls?.small;
  return (
    <span className={cn("bg-brand-soft/60 relative grid size-10 shrink-0 place-items-center overflow-hidden rounded-lg", className)}>
      {picture && (
        // eslint-disable-next-line @next/next/no-img-element -- uploaded pictures come from the API's media address
        <img src={picture} alt="" className="absolute inset-0 size-full object-cover" />
      )}
      <span className={cn("relative grid place-items-center", picture && "size-6 rounded-md bg-white/90")}>
        <CategoryIcon category={category} className={picture ? "size-4 text-sm" : ""} />
      </span>
    </span>
  );
}
