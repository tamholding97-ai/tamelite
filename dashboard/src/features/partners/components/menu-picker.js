"use client";

import { useId, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { ExternalLink, FileText, FileUp, Image as ImageIcon, Trash2, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";

const ACCEPT = "application/pdf,image/jpeg,image/png,image/webp,image/avif,image/heic,image/heif";
const MAX_BYTES = 10 * 1024 * 1024;
const size = (bytes) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

/**
 * A partner's menu (optional): one PDF or picture. Like ImagePicker, nothing is uploaded here: the
 * form saves first, then savePicture(purpose "menu"). `current`: the saved menu ({ id, mimeType,
 * url, originalName, sizeBytes }) or null. `value`: {} (keep), { file } or { remove: true }.
 */
export function MenuPicker({ current, value, onChange }) {
  const t = useTranslations("partners.menu");
  const inputId = useId();
  const inputRef = useRef(null);
  const [error, setError] = useState(null);

  const choose = (file) => {
    setError(null);
    if (!file) return;
    if (file.type !== "application/pdf" && !file.type.startsWith("image/")) return setError(t("wrongType"));
    if (file.size > MAX_BYTES) return setError(t("tooLarge"));
    onChange({ file });
  };
  // What the partner will have after saving
  const shown = value?.file
    ? {
        name: value.file.name,
        bytes: value.file.size,
        pdf: value.file.type === "application/pdf",
        url: null,
      }
    : current && !value?.remove
      ? {
          name: current.originalName || t("file"),
          bytes: current.sizeBytes,
          pdf: current.mimeType === "application/pdf",
          url: current.url,
        }
      : null;
  const Icon = shown?.pdf ? FileText : ImageIcon;

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={inputId} className="text-ink text-sm font-medium">
        {t("label")} <span className="text-muted font-normal">({t("optional")})</span>
      </label>
      <div
        className="border-line bg-paper/60 flex flex-wrap items-center gap-3 rounded-xl border border-dashed p-3"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          choose(e.dataTransfer.files?.[0]);
        }}
      >
        {shown ? (
          <>
            <span className="bg-brand-soft/60 text-brand grid size-10 shrink-0 place-items-center rounded-lg">
              <Icon className="size-5" aria-hidden />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-ink truncate text-sm font-medium" dir="auto">
                {shown.name}
              </p>
              <p className="text-muted text-xs">
                {shown.pdf ? "PDF" : t("picture")}
                {shown.bytes ? ` · ${size(shown.bytes)}` : ""}
                {value?.file && ` · ${t("notSavedYet")}`}
              </p>
            </div>
            {shown.url && (
              <a href={shown.url} target="_blank" rel="noreferrer" className="text-brand inline-flex items-center gap-1 text-sm hover:underline">
                <ExternalLink className="size-3.5" aria-hidden />
                {t("open")}
              </a>
            )}
          </>
        ) : (
          <p className="text-muted flex-1 text-sm">{value?.remove ? t("willRemove") : t("none")}</p>
        )}
        <div className="flex flex-wrap gap-1">
          <Button type="button" variant="secondary" size="sm" onClick={() => inputRef.current?.click()}>
            <FileUp className="size-4" aria-hidden />
            {shown ? t("replace") : t("upload")}
          </Button>
          {value?.file || value?.remove ? (
            <Button type="button" variant="ghost" size="sm" onClick={() => onChange({})}>
              <Undo2 className="size-4" aria-hidden />
              {t("undo")}
            </Button>
          ) : (
            current && (
              <Button type="button" variant="ghost" size="sm" className="text-danger hover:bg-danger-soft" onClick={() => onChange({ remove: true })}>
                <Trash2 className="size-4" aria-hidden />
                {t("remove")}
              </Button>
            )
          )}
        </div>
      </div>
      <input
        ref={inputRef}
        id={inputId}
        type="file"
        accept={ACCEPT}
        className="sr-only"
        tabIndex={-1}
        onChange={(e) => {
          choose(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      {error ? (
        <p role="alert" className="text-danger text-[13px]">
          {error}
        </p>
      ) : (
        <p className="text-muted text-[13px]">{t("hint")}</p>
      )}
    </div>
  );
}
