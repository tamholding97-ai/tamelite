"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { ImagePlus, Undo2, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { Button } from "./button";

const ACCEPT = "image/jpeg,image/png,image/webp,image/avif,image/heic,image/heif";
const MAX_BYTES = 10 * 1024 * 1024;

/**
 * More pictures for an offer (up to `max`). Like ImagePicker, nothing is uploaded here.
 * `current`: the saved pictures; `value`: { add: File[], remove: id[] }.
 */
export function GalleryPicker({ label, hint, current = [], value, onChange, max = 10 }) {
  const t = useTranslations("pictures");
  const inputId = useId();
  const inputRef = useRef(null);
  const [error, setError] = useState(null);
  const add = useMemo(() => value?.add ?? [], [value?.add]);
  const remove = value?.remove ?? [];
  const [previews, setPreviews] = useState([]);

  useEffect(() => {
    const urls = add.map((file) => URL.createObjectURL(file));
    setPreviews(urls);
    return () => urls.forEach((url) => URL.revokeObjectURL(url));
  }, [add]);

  const kept = current.filter((p) => !remove.includes(p.id)).length;
  const room = max - kept - add.length;
  const choose = (files) => {
    setError(null);
    const list = [...(files ?? [])];
    if (list.some((f) => !f.type.startsWith("image/"))) return setError(t("notImage"));
    if (list.some((f) => f.size > MAX_BYTES)) return setError(t("tooLarge"));
    if (list.length > room) setError(t("galleryFull", { max }));
    onChange({ add: [...add, ...list.slice(0, Math.max(room, 0))], remove });
  };
  const tile = "relative size-24 overflow-hidden rounded-lg border border-line";

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={inputId} className="text-ink text-sm font-medium">
        {label}
      </label>
      <div className="flex flex-wrap gap-2">
        {current.map((picture) => {
          const removed = remove.includes(picture.id);
          return (
            <div key={picture.id} className={cn(tile, removed && "opacity-40")}>
              {/* eslint-disable-next-line @next/next/no-img-element -- uploaded pictures come from the API's media address */}
              <img src={picture.urls.small} alt="" className="size-full object-cover" />
              <button
                type="button"
                onClick={() => onChange({ add, remove: removed ? remove.filter((id) => id !== picture.id) : [...remove, picture.id] })}
                aria-label={removed ? t("undo") : t("remove")}
                title={removed ? t("undo") : t("remove")}
                className="bg-surface/90 text-ink absolute end-1 top-1 grid size-6 cursor-pointer place-items-center rounded-full shadow"
              >
                {removed ? <Undo2 className="size-3.5" /> : <X className="size-3.5" />}
              </button>
            </div>
          );
        })}
        {previews.map((url, i) => (
          <div key={url} className={cn(tile, "ring-brand ring-2")}>
            {/* eslint-disable-next-line @next/next/no-img-element -- a local preview of the chosen file */}
            <img src={url} alt="" className="size-full object-cover" />
            <button
              type="button"
              onClick={() => onChange({ add: add.filter((_, j) => j !== i), remove })}
              aria-label={t("remove")}
              title={t("remove")}
              className="bg-surface/90 text-ink absolute end-1 top-1 grid size-6 cursor-pointer place-items-center rounded-full shadow"
            >
              <X className="size-3.5" />
            </button>
          </div>
        ))}
        {room > 0 && (
          <Button type="button" variant="secondary" className="h-24 w-24 flex-col text-xs" onClick={() => inputRef.current?.click()}>
            <ImagePlus className="size-5" aria-hidden />
            {t("add")}
          </Button>
        )}
      </div>
      <input
        ref={inputRef}
        id={inputId}
        type="file"
        multiple
        accept={ACCEPT}
        className="sr-only"
        tabIndex={-1}
        onChange={(e) => {
          choose(e.target.files);
          e.target.value = "";
        }}
      />
      {error ? (
        <p role="alert" className="text-danger text-[13px]">
          {error}
        </p>
      ) : (
        <p className="text-muted text-[13px]">{hint ?? t("hint")}</p>
      )}
    </div>
  );
}
