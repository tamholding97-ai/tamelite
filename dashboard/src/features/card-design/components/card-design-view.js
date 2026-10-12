"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";
import { AlertCircle, ChevronDown, FileCode2, RotateCcw, Undo2, WalletCards } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { ImagePicker } from "@/components/ui/image-picker";
import { Input, Select } from "@/components/ui/input";
import { Panel } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { StatusTabs } from "@/components/ui/status-tabs";
import { Switch } from "@/components/ui/switch";
import { useErrorMessage } from "@/hooks/use-error-message";
import { cn } from "@/lib/cn";
import { attachmentsService, savePicture } from "@/services/attachments.service";
import { useCardTemplates, useResetCardTemplate, useUpdateCardTemplate } from "../hooks/use-card-templates";
import { CARD_HEIGHT, CARD_ROUNDED, CARD_WIDTH, CardFace } from "./card-preview";

// Card Design: for each paid card type (free cards have no physical card), its artwork and where the
// app draws the holder's name, card number, expiry (front) and QR (back), on an 816 x 514 card.

const WEIGHTS = [300, 400, 500, 600, 700, 800];
const HEX = /^#[0-9A-Fa-f]{6}$/;

// The number fields of each part; the optional ones may be left empty
const NUMBERS = {
  holderName: ["x", "y", "fontSize", "letterSpacing", "maxWidth"],
  cardNumber: ["x", "y", "fontSize", "letterSpacing", "groupBy"],
  expiry: ["x", "y", "fontSize", "letterSpacing"],
  qr: ["x", "y", "size", "cornerRadius", "padding"],
  photoWindow: ["x", "y", "width", "height", "cornerRadius"],
};

// Where a member's own photo goes when the window is switched on (then adjusted in the form)
const DEFAULT_WINDOWS = {
  front: { x: 470, y: 48, width: 300, height: 300, cornerRadius: 24 },
  back: { x: 560, y: 48, width: 210, height: 210, cornerRadius: 24 },
};
const OPTIONAL = new Set(["letterSpacing", "maxWidth"]);

/** The form's values (strings while typing) as the layout to save, or null when a number or colour is invalid. */
function toLayout(form) {
  let valid = true;
  const part = (name, values) => {
    const out = { ...values };
    for (const field of NUMBERS[name]) {
      const raw = values[field];
      if ((raw === "" || raw === undefined || raw === null) && OPTIONAL.has(field)) {
        delete out[field];
        continue;
      }
      const n = Number(raw);
      if (raw === "" || !Number.isFinite(n)) valid = false;
      out[field] = n;
    }
    if ("fontWeight" in out) out.fontWeight = Number(out.fontWeight);
    for (const key of ["color", "background"]) if (key in out && !HEX.test(out[key])) valid = false;
    return out;
  };
  const layout = {
    canvas: { width: CARD_WIDTH, height: CARD_HEIGHT },
    front: {
      holderName: part("holderName", form.front.holderName),
      cardNumber: part("cardNumber", form.front.cardNumber),
      expiry: part("expiry", form.front.expiry),
      photoWindow: form.front.photoWindow ? part("photoWindow", form.front.photoWindow) : null,
    },
    back: { qr: part("qr", form.back.qr), photoWindow: form.back.photoWindow ? part("photoWindow", form.back.photoWindow) : null },
  };
  return valid ? layout : null;
}

export function CardDesignView() {
  const t = useTranslations("cardDesign");
  const tc = useTranslations("common");
  const errorMessage = useErrorMessage();
  const { data, isPending, isError, error, refetch } = useCardTemplates();
  // ?type=vip (e.g. from Card Types) opens that card type
  const [selected, setSelected] = useState(useSearchParams().get("type"));
  const items = data?.items ?? [];
  const template = items.find((i) => i.cardType.key === selected) ?? items[0];

  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      {isPending ? (
        <Panel>
          <div className="grid h-40 place-items-center">
            <Spinner label={tc("loading")} />
          </div>
        </Panel>
      ) : isError ? (
        <Panel>
          <StateMessage
            icon={AlertCircle}
            title={t("loadFailed")}
            description={errorMessage(error)}
            action={
              <Button variant="secondary" onClick={() => refetch()}>
                {tc("retry")}
              </Button>
            }
          />
        </Panel>
      ) : !template ? (
        <Panel>
          <StateMessage icon={WalletCards} title={t("empty")} description={t("emptyHint")} />
        </Panel>
      ) : (
        <div className="flex flex-col gap-4">
          <StatusTabs
            label={t("cardTypes")}
            options={items.map((i) => ({ value: i.cardType.key, label: i.cardType.isActive ? i.cardType.name : `${i.cardType.name} (${t("inactive")})` }))}
            value={template.cardType.key}
            onChange={setSelected}
          />
          {/* A new card type or a new version (after saving / resetting) starts the form again from what's saved */}
          <TemplateEditor key={`${template.cardType.key}:${template.version}`} template={template} />
        </div>
      )}
    </>
  );
}

const pictureUrl = (picture) => picture?.urls?.large ?? picture?.urls?.medium ?? picture?.url ?? null;
/** Whether a saved side picture came from an SVG upload (both its layers keep the SVG's name). */
const fromSvg = (picture) => /\.svg$/i.test(picture?.originalName ?? "");

function useArtworkUrl(current, choice) {
  const [url, setUrl] = useState(null);
  useEffect(() => {
    if (!choice?.file) return setUrl(null);
    const objectUrl = URL.createObjectURL(choice.file);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [choice?.file]);
  if (url) return url;
  if (choice?.remove) return null;
  return pictureUrl(current);
}

function TemplateEditor({ template }) {
  const t = useTranslations("cardDesign");
  const tc = useTranslations("common");
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  const update = useUpdateCardTemplate();
  const reset = useResetCardTemplate();
  const [confirm, confirmDialog] = useConfirm();
  const [form, setForm] = useState(template.layout);
  const [front, setFront] = useState({});
  const [back, setBack] = useState({});
  const [frontOverlay, setFrontOverlay] = useState({});
  const [backOverlay, setBackOverlay] = useState({});
  // Each side's pictures come from two PNGs (artwork + overlay) or one SVG with both layers; a side
  // last saved from an SVG opens in SVG mode
  const [mode, setMode] = useState({ front: fromSvg(template.frontImage) ? "svg" : "png", back: fromSvg(template.backImage) ? "svg" : "png" });
  const [frontSvg, setFrontSvg] = useState({});
  const [backSvg, setBackSvg] = useState({});
  const [saving, setSaving] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  // The side shown and edited, and the part being edited (outlined on the card)
  const [side, setSide] = useState("front");
  const [tab, setTab] = useState("picture");
  const frontUrl = useArtworkUrl(template.frontImage, front);
  const backUrl = useArtworkUrl(template.backImage, back);
  const frontOverlayUrl = useArtworkUrl(template.frontOverlay, frontOverlay);
  const backOverlayUrl = useArtworkUrl(template.backOverlay, backOverlay);
  const frontSvgUrl = useArtworkUrl(null, frontSvg);
  const backSvgUrl = useArtworkUrl(null, backSvg);
  const { cardType } = template;

  const layout = toLayout(form);
  const pending = { front: mode.front === "svg" ? [frontSvg] : [front, frontOverlay], back: mode.back === "svg" ? [backSvg] : [back, backOverlay] };
  const pictureChanged = [...pending.front, ...pending.back].some((choice) => Boolean(choice.file || choice.remove));
  const changed = pictureChanged || JSON.stringify(layout) !== JSON.stringify(toLayout(template.layout));

  const set = (side, part, field) => (value) => setForm((f) => ({ ...f, [side]: { ...f[side], [part]: { ...f[side][part], [field]: value } } }));

  const save = async () => {
    if (!layout) return;
    if (!(await confirm({ title: t("confirmSave.title", { name: cardType.name }), description: t("confirmSave.description"), confirmLabel: t("save") }))) return;
    setSaving(true);
    try {
      const sides = [
        { side: "front", svg: frontSvg, artwork: [template.frontImage, front], overlay: [template.frontOverlay, frontOverlay] },
        { side: "back", svg: backSvg, artwork: [template.backImage, back], overlay: [template.backOverlay, backOverlay] },
      ];
      for (const s of sides) {
        if (mode[s.side] === "svg") {
          if (s.svg.file) await attachmentsService.uploadCardSvg({ cardTypeId: cardType.id, side: s.side, file: s.svg.file });
          continue;
        }
        await savePicture({ ownerType: "card_type", ownerId: cardType.id, purpose: `card_${s.side}`, current: s.artwork[0], choice: s.artwork[1] });
        await savePicture({ ownerType: "card_type", ownerId: cardType.id, purpose: `card_${s.side}_overlay`, current: s.overlay[0], choice: s.overlay[1] });
      }
      await update.mutateAsync({ key: cardType.key, layout });
      toast.success(t("saved", { name: cardType.name }));
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  const doReset = () =>
    reset.mutate(cardType.key, {
      onSuccess: () => {
        setConfirmReset(false);
        toast.success(t("resetDone", { name: cardType.name }));
      },
      onError: (error) => toast.error(errorMessage(error)),
    });

  // A part lives on one side (the picture and the photo window on the side shown)
  const sideOf = (part) => (part === "qr" ? "back" : ["holderName", "cardNumber", "expiry"].includes(part) ? "front" : side);
  const pick = (part) => {
    setSide(sideOf(part));
    setTab(part);
  };
  const tabs = side === "front" ? ["picture", "holderName", "cardNumber", "expiry", "photoWindow"] : ["picture", "qr", "photoWindow"];
  const current = tabs.includes(tab) ? tab : "picture";
  const box = form[side].photoWindow;
  const setBox = (value) => setForm((f) => ({ ...f, [side]: { ...f[side], photoWindow: value } }));
  const pictures =
    side === "front"
      ? {
          artwork: [template.frontImage, front, setFront],
          overlay: [template.frontOverlay, frontOverlay, setFrontOverlay],
          svg: [frontSvg, setFrontSvg],
          urls: [frontUrl, frontOverlayUrl, frontSvgUrl],
        }
      : {
          artwork: [template.backImage, back, setBack],
          overlay: [template.backOverlay, backOverlay, setBackOverlay],
          svg: [backSvg, setBackSvg],
          urls: [backUrl, backOverlayUrl, backSvgUrl],
        };
  // A new SVG is previewed whole (the server splits it into the artwork and the overlay when saving)
  const [shownImage, shownOverlay] = mode[side] === "svg" && pictures.urls[2] ? [pictures.urls[2], null] : [pictures.urls[0], pictures.urls[1]];
  // Switching drops what was chosen but not saved on this side
  const switchMode = (value) => {
    pictures.artwork[2]({});
    pictures.overlay[2]({});
    pictures.svg[1]({});
    setMode((m) => ({ ...m, [side]: value }));
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-end gap-3">
        <p className="text-muted me-auto text-[13px]">
          {t("version", { version: template.version })} · {format.dateTime(new Date(template.updatedAt), { dateStyle: "medium", timeStyle: "short" })}
          {template.updatedBy ? ` · ${template.updatedBy}` : ""}
        </p>
        {!layout && <span className="text-danger text-[13px]">{t("invalid")}</span>}
        <Button variant="secondary" onClick={() => setConfirmReset(true)}>
          <RotateCcw className="size-4" aria-hidden />
          {t("reset")}
        </Button>
        <Button onClick={save} disabled={!changed || !layout} loading={saving}>
          {t("save")}
        </Button>
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        <Panel className="flex flex-col gap-3 p-5 lg:sticky lg:top-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-ink text-[15px] font-semibold">{t("previewTitle", { name: cardType.name })}</h2>
            <Segmented label={t("side")} options={["front", "back"].map((value) => ({ value, label: t(value) }))} value={side} onChange={setSide} />
          </div>
          <CardFace
            side={side}
            image={shownImage}
            overlay={shownOverlay}
            photoPlaceholder={t("photoWindow.placeholder")}
            layout={form}
            emptyLabel={t("noArtwork")}
            highlight={current}
            onPick={pick}
          />
          <p className="text-muted text-[13px]">{t("previewHint")}</p>
        </Panel>

        <Panel className="overflow-hidden">
          <div role="tablist" aria-label={t("parts.label")} className="border-line scrollbar-none flex gap-1 overflow-x-auto border-b px-3 pt-3">
            {tabs.map((key) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={current === key}
                onClick={() => setTab(key)}
                className={cn(
                  "-mb-px shrink-0 cursor-pointer border-b-2 px-3 pb-2.5 text-[13.5px] font-semibold whitespace-nowrap transition-colors",
                  current === key ? "border-brand text-brand" : "text-muted hover:text-ink border-transparent",
                )}
              >
                {t(`tabs.${key}`)}
              </button>
            ))}
          </div>

          <div className="p-5">
            {current === "picture" && mode[side] === "svg" && (
              <div className="flex flex-col gap-4">
                <PictureMode value={mode[side]} onChange={switchMode} side={side} />
                <SvgPicker
                  label={t("svg.title")}
                  current={[pictureUrl(pictures.artwork[0]), pictureUrl(pictures.overlay[0])]}
                  currentName={fromSvg(pictures.artwork[0]) ? pictures.artwork[0].originalName : null}
                  value={pictures.svg[0]}
                  previewUrl={pictures.urls[2]}
                  onChange={pictures.svg[1]}
                />
                <SvgHelp />
              </div>
            )}

            {current === "picture" && mode[side] === "png" && (
              <div className="flex flex-col gap-4">
                <PictureMode value={mode[side]} onChange={switchMode} side={side} />
                <div className="grid gap-4 sm:grid-cols-2">
                  <ImagePicker
                    label={t("artwork.title")}
                    current={pictures.artwork[0]}
                    value={pictures.artwork[1]}
                    onChange={pictures.artwork[2]}
                    aspect="aspect-[816/514]"
                    boxClassName={CARD_ROUNDED}
                    width="w-full"
                    hint={t("artwork.size")}
                  />
                  <ImagePicker
                    label={t("overlay.title")}
                    current={pictures.overlay[0]}
                    value={pictures.overlay[1]}
                    onChange={pictures.overlay[2]}
                    aspect="aspect-[816/514]"
                    boxClassName={CARD_ROUNDED}
                    width="w-full"
                    hint={t("overlay.size")}
                  />
                </div>
                <p className="text-muted bg-paper/70 rounded-lg px-3 py-2 text-[13px]">{t("overlay.hint")}</p>
              </div>
            )}

            {current === "holderName" && (
              <TextPart values={form.front.holderName} onChange={(field) => set("front", "holderName", field)}>
                <NumberField label={t("fields.maxWidth")} hint={t("fields.optional")} value={form.front.holderName.maxWidth} onChange={set("front", "holderName", "maxWidth")} />
                <Field label={t("fields.uppercase")}>
                  <div className="flex h-10 items-center">
                    <Switch checked={Boolean(form.front.holderName.uppercase)} onChange={set("front", "holderName", "uppercase")} label={t("fields.uppercase")} />
                  </div>
                </Field>
              </TextPart>
            )}

            {current === "cardNumber" && (
              <TextPart values={form.front.cardNumber} onChange={(field) => set("front", "cardNumber", field)}>
                <NumberField label={t("fields.groupBy")} hint={t("fields.groupByHint")} value={form.front.cardNumber.groupBy} onChange={set("front", "cardNumber", "groupBy")} step={1} />
              </TextPart>
            )}

            {current === "expiry" && <TextPart description={t("parts.expiryHint")} values={form.front.expiry} onChange={(field) => set("front", "expiry", field)} />}

            {current === "qr" && (
              <div className="flex flex-col gap-3">
                <p className="text-muted text-[13px]">{t("parts.qrHint")}</p>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  <NumberField label={t("fields.x")} value={form.back.qr.x} onChange={set("back", "qr", "x")} />
                  <NumberField label={t("fields.y")} value={form.back.qr.y} onChange={set("back", "qr", "y")} />
                  <NumberField label={t("fields.size")} value={form.back.qr.size} onChange={set("back", "qr", "size")} />
                  <NumberField label={t("fields.cornerRadius")} value={form.back.qr.cornerRadius} onChange={set("back", "qr", "cornerRadius")} />
                  <NumberField label={t("fields.padding")} value={form.back.qr.padding} onChange={set("back", "qr", "padding")} />
                  <ColorField label={t("fields.background")} value={form.back.qr.background} onChange={set("back", "qr", "background")} />
                </div>
              </div>
            )}

            {current === "photoWindow" && (
              <div className="flex flex-col gap-4">
                <p className="text-muted text-[13px]">{t("photoWindow.hint")}</p>
                <div className="border-line flex items-center justify-between gap-3 rounded-xl border px-4 py-3">
                  <span className="text-ink text-sm font-medium">{t("photoWindow.toggleLabel", { side: t(side) })}</span>
                  <Switch checked={Boolean(box)} onChange={(on) => setBox(on ? DEFAULT_WINDOWS[side] : null)} label={t("photoWindow.toggleLabel", { side: t(side) })} />
                </div>
                {box ? (
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                    <NumberField label={t("fields.x")} value={box.x} onChange={(v) => setBox({ ...box, x: v })} />
                    <NumberField label={t("fields.y")} value={box.y} onChange={(v) => setBox({ ...box, y: v })} />
                    <NumberField label={t("fields.cornerRadius")} value={box.cornerRadius} onChange={(v) => setBox({ ...box, cornerRadius: v })} />
                    <NumberField label={t("photoWindow.width")} value={box.width} onChange={(v) => setBox({ ...box, width: v })} />
                    <NumberField label={t("photoWindow.height")} value={box.height} onChange={(v) => setBox({ ...box, height: v })} />
                  </div>
                ) : (
                  <p className="text-muted text-[13px]">{t("photoWindow.off")}</p>
                )}
              </div>
            )}
          </div>
        </Panel>
      </div>

      {confirmDialog}
      <Dialog open={confirmReset} onClose={() => setConfirmReset(false)} title={t("resetDialog.title", { name: cardType.name })} description={t("resetDialog.description")} closeLabel={tc("cancel")}>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setConfirmReset(false)}>
            {tc("cancel")}
          </Button>
          <Button onClick={doReset} loading={reset.isPending}>
            {t("resetDialog.confirm")}
          </Button>
        </div>
      </Dialog>
    </div>
  );
}

/** Two or more choices in a pill (Front / Back). */
function Segmented({ label, options, value, onChange }) {
  return (
    <div role="tablist" aria-label={label} className="border-line bg-paper/70 flex gap-1 rounded-full border p-1">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="tab"
          aria-selected={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn("cursor-pointer rounded-full px-3.5 py-1 text-[13px] font-semibold transition-colors", value === o.value ? "bg-ink text-white" : "text-muted hover:text-ink")}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** How a side's pictures are given: two PNGs (artwork + overlay) or one SVG with both layers. */
function PictureMode({ value, onChange, side }) {
  const t = useTranslations("cardDesign");
  return (
    <div className="border-line flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3">
      <span className="text-ink text-sm font-medium">{t("svg.modeLabel", { side: t(side) })}</span>
      <Segmented
        label={t("svg.modeLabel", { side: t(side) })}
        options={[
          { value: "png", label: t("svg.modePng") },
          { value: "svg", label: t("svg.modeSvg") },
        ]}
        value={value}
        onChange={(v) => v !== value && onChange(v)}
      />
    </div>
  );
}

/** How to prepare the SVG: folded away, opened with the arrow. */
function SvgHelp() {
  const t = useTranslations("cardDesign");
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className="bg-paper/70 rounded-lg text-[13px]">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-controls={id}
        className="text-ink hover:text-brand flex w-full cursor-pointer items-center justify-between gap-2 px-3 py-2 font-medium"
      >
        {t("svg.helpTitle")}
        <ChevronDown className={cn("size-4 shrink-0 transition-transform", open && "rotate-180")} aria-hidden />
      </button>
      {open && (
        <div id={id} className="text-muted flex flex-col gap-1 px-3 pb-2">
          <p>{t("svg.hint")}</p>
          <p>{t("svg.memberDetails")}</p>
          <p>{t("svg.outlines")}</p>
        </div>
      )}
    </div>
  );
}

const MAX_SVG_BYTES = 10 * 1024 * 1024;

/**
 * Choose a card side's SVG. Nothing is uploaded here: saving sends it (the server splits it). `current`
 * is the saved [artwork, overlay] urls (shown one over the other), `value` {} or { file }.
 */
function SvgPicker({ label, current, currentName, value, previewUrl, onChange }) {
  const t = useTranslations("cardDesign");
  const tp = useTranslations("pictures");
  const inputRef = useRef(null);
  const inputId = useId();
  const [error, setError] = useState(null);
  const choose = (file) => {
    setError(null);
    if (!file) return;
    if (!/\.svg$/i.test(file.name) && file.type !== "image/svg+xml") return setError(t("svg.notSvg"));
    if (file.size > MAX_SVG_BYTES) return setError(tp("tooLarge"));
    onChange({ file });
  };
  const [artwork, overlay] = previewUrl ? [previewUrl, null] : current;

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={inputId} className="text-ink text-sm font-medium">
        {label}
      </label>
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          choose(e.dataTransfer.files?.[0]);
        }}
        className={cn("border-line bg-paper/60 hover:border-brand group relative aspect-[816/514] w-full cursor-pointer overflow-hidden border border-dashed", CARD_ROUNDED)}
        aria-label={artwork ? tp("change") : t("svg.choose")}
      >
        {artwork ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element -- a local SVG file or the API's media address */}
            <img src={artwork} alt="" className="absolute inset-0 size-full object-cover" />
            {/* eslint-disable-next-line @next/next/no-img-element -- the API's media address */}
            {overlay && <img src={overlay} alt="" className="absolute inset-0 size-full object-cover" />}
            <span className="absolute inset-x-0 bottom-0 bg-black/50 py-1 text-center text-xs font-medium text-white opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
              {tp("change")}
            </span>
          </>
        ) : (
          <span className="text-muted absolute inset-0 flex flex-col items-center justify-center gap-1 text-xs">
            <FileCode2 className="size-5" aria-hidden />
            {t("svg.choose")}
          </span>
        )}
      </button>
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-muted me-auto text-[13px]">
          {value?.file ? t("svg.chosen", { name: value.file.name }) : currentName ? t("svg.saved", { name: currentName }) : t("svg.none")}
        </p>
        {value?.file && (
          <Button type="button" variant="ghost" size="sm" onClick={() => onChange({})}>
            <Undo2 className="size-4" aria-hidden />
            {tp("undo")}
          </Button>
        )}
      </div>
      <input
        ref={inputRef}
        id={inputId}
        type="file"
        accept=".svg,image/svg+xml"
        className="sr-only"
        tabIndex={-1}
        onChange={(e) => {
          choose(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      {error && (
        <p role="alert" className="text-danger text-[13px]">
          {error}
        </p>
      )}
    </div>
  );
}

/** A text on the card: position, size, spacing, weight and colour (plus `children` for its own settings). */
function TextPart({ description, values, onChange, children }) {
  const t = useTranslations("cardDesign");
  return (
    <div className="flex flex-col gap-3">
      {description && <p className="text-muted text-[13px]">{description}</p>}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <NumberField label={t("fields.x")} value={values.x} onChange={onChange("x")} />
        <NumberField label={t("fields.y")} value={values.y} onChange={onChange("y")} />
        <NumberField label={t("fields.fontSize")} value={values.fontSize} onChange={onChange("fontSize")} step={0.1} />
        <NumberField label={t("fields.letterSpacing")} hint={t("fields.optional")} value={values.letterSpacing} onChange={onChange("letterSpacing")} step={0.1} />
        <Field label={t("fields.fontWeight")}>
          <Select value={String(values.fontWeight)} onChange={(e) => onChange("fontWeight")(Number(e.target.value))}>
            {WEIGHTS.map((w) => (
              <option key={w} value={w}>
                {t(`weights.${w}`)}
              </option>
            ))}
          </Select>
        </Field>
        <ColorField label={t("fields.color")} value={values.color} onChange={onChange("color")} />
        {children}
      </div>
    </div>
  );
}

function NumberField({ label, hint, value, onChange, step = 1 }) {
  return (
    <Field label={label} hint={hint}>
      <Input type="number" inputMode="decimal" step={step} value={value ?? ""} onChange={(e) => onChange(e.target.value)} />
    </Field>
  );
}

function ColorField({ label, value, onChange }) {
  const t = useTranslations("cardDesign");
  const valid = HEX.test(value ?? "");
  return (
    <Field label={label} error={valid ? null : t("fields.colorInvalid")}>
      <div className="flex items-center gap-2">
        <input
          type="color"
          value={valid ? value : "#000000"}
          onChange={(e) => onChange(e.target.value.toUpperCase())}
          className="border-line h-10 w-11 shrink-0 cursor-pointer rounded-lg border bg-white p-1"
          aria-label={label}
        />
        <Input value={value ?? ""} onChange={(e) => onChange(e.target.value.trim())} maxLength={7} className="font-mono uppercase" aria-invalid={!valid} dir="ltr" />
      </div>
    </Field>
  );
}
