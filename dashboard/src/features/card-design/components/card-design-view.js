"use client";

import { useEffect, useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { AlertCircle, RotateCcw, WalletCards } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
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
import { savePicture } from "@/services/attachments.service";
import { useCardTemplates, useResetCardTemplate, useUpdateCardTemplate } from "../hooks/use-card-templates";
import { CARD_HEIGHT, CARD_WIDTH, CardFace } from "./card-preview";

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
  const [selected, setSelected] = useState(null);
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
  return current?.urls?.large ?? current?.urls?.medium ?? current?.url ?? null;
}

function TemplateEditor({ template }) {
  const t = useTranslations("cardDesign");
  const tc = useTranslations("common");
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  const update = useUpdateCardTemplate();
  const reset = useResetCardTemplate();
  const [form, setForm] = useState(template.layout);
  const [front, setFront] = useState({});
  const [back, setBack] = useState({});
  const [frontOverlay, setFrontOverlay] = useState({});
  const [backOverlay, setBackOverlay] = useState({});
  const [saving, setSaving] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  // The side shown and edited, and the part being edited (outlined on the card)
  const [side, setSide] = useState("front");
  const [tab, setTab] = useState("picture");
  const frontUrl = useArtworkUrl(template.frontImage, front);
  const backUrl = useArtworkUrl(template.backImage, back);
  const frontOverlayUrl = useArtworkUrl(template.frontOverlay, frontOverlay);
  const backOverlayUrl = useArtworkUrl(template.backOverlay, backOverlay);
  const { cardType } = template;

  const layout = toLayout(form);
  const pictureChanged = [front, back, frontOverlay, backOverlay].some((choice) => Boolean(choice.file || choice.remove));
  const changed = pictureChanged || JSON.stringify(layout) !== JSON.stringify(toLayout(template.layout));

  const set = (side, part, field) => (value) => setForm((f) => ({ ...f, [side]: { ...f[side], [part]: { ...f[side][part], [field]: value } } }));

  const save = async () => {
    if (!layout) return;
    setSaving(true);
    try {
      await savePicture({ ownerType: "card_type", ownerId: cardType.id, purpose: "card_front", current: template.frontImage, choice: front });
      await savePicture({ ownerType: "card_type", ownerId: cardType.id, purpose: "card_back", current: template.backImage, choice: back });
      await savePicture({ ownerType: "card_type", ownerId: cardType.id, purpose: "card_front_overlay", current: template.frontOverlay, choice: frontOverlay });
      await savePicture({ ownerType: "card_type", ownerId: cardType.id, purpose: "card_back_overlay", current: template.backOverlay, choice: backOverlay });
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
      ? { artwork: [template.frontImage, front, setFront], overlay: [template.frontOverlay, frontOverlay, setFrontOverlay] }
      : { artwork: [template.backImage, back, setBack], overlay: [template.backOverlay, backOverlay, setBackOverlay] };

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
            image={side === "front" ? frontUrl : backUrl}
            overlay={side === "front" ? frontOverlayUrl : backOverlayUrl}
            photoPlaceholder={t("photoWindow.placeholder")}
            layout={form}
            emptyLabel={t("noArtwork")}
            highlight={current}
            onPick={pick}
          />
          <p className="text-muted text-[13px]">{t("previewHint")}</p>
        </Panel>

        <Panel className="overflow-hidden">
          <div role="tablist" aria-label={t("parts.label")} className="border-line flex gap-1 overflow-x-auto border-b px-3 pt-3">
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
            {current === "picture" && (
              <div className="flex flex-col gap-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <ImagePicker
                    label={t("artwork.title")}
                    current={pictures.artwork[0]}
                    value={pictures.artwork[1]}
                    onChange={pictures.artwork[2]}
                    aspect="aspect-[816/514]"
                    width="w-full"
                    hint={t("artwork.size")}
                  />
                  <ImagePicker
                    label={t("overlay.title")}
                    current={pictures.overlay[0]}
                    value={pictures.overlay[1]}
                    onChange={pictures.overlay[2]}
                    aspect="aspect-[816/514]"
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
