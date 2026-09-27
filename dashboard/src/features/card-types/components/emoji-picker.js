"use client";

import { cn } from "@/lib/cn";
import { controlClass } from "@/components/ui/input";

/** A few suggested emojis plus a box for any other one. `value` / `onChange` like an input. */
export function EmojiPicker({ id, value, onChange, options, label }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {options.map((emoji) => (
        <button
          key={emoji}
          type="button"
          onClick={() => onChange(emoji)}
          aria-label={`${label} ${emoji}`}
          aria-pressed={value === emoji}
          className={cn(
            "grid size-9 cursor-pointer place-items-center rounded-lg border text-lg transition-colors",
            value === emoji ? "border-brand bg-brand-soft" : "border-line bg-surface hover:bg-paper",
          )}
        >
          {emoji}
        </button>
      ))}
      <input
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value.slice(0, 16))}
        aria-label={label}
        className={cn(controlClass, "h-9 w-16 px-2 text-center text-lg")}
      />
    </div>
  );
}
