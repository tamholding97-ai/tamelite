import { ChevronRight } from "lucide-react";
import { Link } from "@/i18n/navigation";

/** Where you are: each step but the last is a link (e.g. Categories › Food & Beverages). */
export function Breadcrumbs({ items, label = "Breadcrumb" }) {
  return (
    <nav aria-label={label} className="mb-3">
      <ol className="text-muted flex flex-wrap items-center gap-1 text-sm">
        {items.map((item, i) => {
          const last = i === items.length - 1;
          return (
            <li key={`${item.href ?? ""}-${item.label}`} className="flex items-center gap-1">
              {item.href && !last ? (
                <Link href={item.href} className="hover:text-brand rounded px-1 font-medium hover:underline">
                  {item.label}
                </Link>
              ) : (
                <span className={last ? "text-ink px-1 font-semibold" : "px-1"} aria-current={last ? "page" : undefined}>
                  {item.label}
                </span>
              )}
              {!last && <ChevronRight className="size-3.5 rtl:rotate-180" aria-hidden />}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
