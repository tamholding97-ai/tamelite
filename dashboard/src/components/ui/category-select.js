"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Check, ChevronDown, CornerDownRight } from "lucide-react";
import { cn } from "@/lib/cn";
import { controlClass } from "./input";
import { CategoryIcon } from "./category-icon";

/**
 * Choose a category: main categories in bold on a tinted row with their icon, their sub-categories
 * indented under them. Active ones only (and the current value). `items`: GET /categories items.
 * `value` "" = any.
 */
export function CategorySelect({ id, items, value, onChange, anyLabel, label }) {
  const t = useTranslations("common");
  const listId = useId();
  const boxRef = useRef(null);
  const [open, setOpen] = useState(false);
  const [focus, setFocus] = useState(-1);

  // Tree order: each active main category, then its active sub-categories
  const options = useMemo(() => {
    const keep = (c) => c.isShown || c.id === value;
    const out = [{ id: "", name: anyLabel, depth: -1 }];
    for (const main of items.filter((c) => c.depth === 0 && keep(c))) {
      out.push(main);
      for (const sub of items.filter((c) => c.parentId === main.id && keep(c))) out.push(sub);
    }
    return out;
  }, [items, value, anyLabel]);
  const selected = options.find((o) => o.id === (value ?? "")) ?? options[0];

  useEffect(() => {
    if (!open) return;
    const close = (e) => !boxRef.current?.contains(e.target) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  const choose = (option) => {
    onChange(option.id);
    setOpen(false);
  };
  const onKeyDown = (e) => {
    if (!open && ["ArrowDown", "Enter", " "].includes(e.key)) {
      e.preventDefault();
      setOpen(true);
      setFocus(Math.max(0, options.indexOf(selected)));
      return;
    }
    if (!open) return;
    if (e.key === "Escape") {
      e.preventDefault();
      setOpen(false);
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setFocus((f) => Math.min(options.length - 1, Math.max(0, f + (e.key === "ArrowDown" ? 1 : -1))));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (options[focus]) choose(options[focus]);
    }
  };

  return (
    <div ref={boxRef} className="relative">
      <button
        id={id}
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-label={label}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={onKeyDown}
        className={cn(controlClass, "flex cursor-pointer items-center gap-2 text-start")}
      >
        {selected.depth >= 0 && <CategoryIcon category={selected} className="size-4 text-sm" />}
        <span className={cn("min-w-0 flex-1 truncate", selected.depth === -1 && "text-muted")}>
          {selected.depth === 1 ? `${items.find((c) => c.id === selected.parentId)?.name ?? ""} › ${selected.name}` : selected.name}
        </span>
        <ChevronDown className="text-muted size-4 shrink-0" aria-hidden />
      </button>
      {open && (
        <ul
          id={listId}
          role="listbox"
          className="border-line bg-surface absolute z-30 mt-1 max-h-72 w-full min-w-64 overflow-y-auto rounded-lg border py-1 shadow-lg"
        >
          {options.map((o, i) => {
            const isSelected = o.id === selected.id;
            return (
              <li
                key={o.id || "any"}
                role="option"
                aria-selected={isSelected}
                onMouseEnter={() => setFocus(i)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => choose(o)}
                className={cn(
                  "flex cursor-pointer items-center gap-2 px-3 py-1.5 text-sm",
                  o.depth === 0 && "bg-brand-soft/35 text-ink mt-1 font-semibold first:mt-0",
                  o.depth === 1 && "text-ink/85 ps-8",
                  o.depth === -1 && "text-muted",
                  focus === i && "bg-brand-soft/70",
                )}
              >
                {o.depth === 1 && <CornerDownRight className="text-muted size-3.5 shrink-0" aria-hidden />}
                {o.depth >= 0 && <CategoryIcon category={o} className="size-4 text-sm" />}
                <span className="min-w-0 flex-1 truncate">{o.name}</span>
                {isSelected && <Check className="text-brand size-4 shrink-0" aria-hidden />}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
