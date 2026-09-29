import { cn } from "@/lib/cn";

/**
 * A category's icon: the line icon of a main category (`iconSvg`), otherwise its emoji. The SVG
 * comes from the Dashboard API's own icon set (never typed in by anyone), drawn in the text colour.
 */
export function CategoryIcon({ category, className }) {
  if (category?.iconSvg) {
    return (
      <span
        aria-hidden
        className={cn("text-brand inline-grid size-5 shrink-0 place-items-center [&>svg]:size-full", className)}
        dangerouslySetInnerHTML={{ __html: category.iconSvg }}
      />
    );
  }
  return (
    <span aria-hidden className={cn("text-base leading-none", className)}>
      {category?.icon || "🏷️"}
    </span>
  );
}

/** One icon from GET /categories/icons ({ svg }). */
export function SvgIcon({ svg, className }) {
  return <span aria-hidden className={cn("inline-grid size-5 place-items-center [&>svg]:size-full", className)} dangerouslySetInnerHTML={{ __html: svg }} />;
}
