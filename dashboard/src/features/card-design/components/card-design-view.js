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
import { Panel, PanelHeader } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { StatusTabs } from "@/components/ui/status-tabs";
import { Switch } from "@/components/ui/switch";
import { useErrorMessage } from "@/hooks/use-error-message";
import { savePicture } from "@/services/attachments.service";
import { useCardTemplates, useResetCardTemplate, useUpdateCardTemplate } from "../hooks/use-card-templates";
import { CARD_HEIGHT, CARD_WIDTH, CardPreview } from "./card-preview";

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

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
      <Panel className="flex flex-col gap-4 p-5 xl:sticky xl:top-4 xl:self-start">
        <PanelHeader className="px-0 pt-0 pb-3" title={t("previewTitle", { name: cardType.name })} description={t("previewHint")} />
        <CardPreview side="front" image={frontUrl} overlay={frontOverlayUrl} photoPlaceholder={t("photoWindow.placeholder")} layout={form} label={t("front")} emptyLabel={t("noArtwork")} />
        <CardPreview side="back" image={backUrl} overlay={backOverlayUrl} photoPlaceholder={t("photoWindow.placeholder")} layout={form} label={t("back")} emptyLabel={t("noArtwork")} />
        <p className="text-muted text-[13px]">
          {t("version", { version: template.version })} · {format.dateTime(new Date(template.updatedAt), { dateStyle: "medium", timeStyle: "short" })}
          {template.updatedBy ? ` · ${template.updatedBy}` : ""}
        </p>
      </Panel>

      <div className="flex flex-col gap-4">
        <Panel className="p-5">
          <PanelHeader className="mb-4 px-0 pt-0 pb-3" title={t("artwork.title")} description={t("artwork.hint")} />
          <div className="grid gap-4 sm:grid-cols-2">
            <ImagePicker label={t("front")} current={template.frontImage} value={front} onChange={setFront} aspect="aspect-[816/514]" width="w-full" hint={t("artwork.size")} />
            <ImagePicker label={t("back")} current={template.backImage} value={back} onChange={setBack} aspect="aspect-[816/514]" width="w-full" hint={t("artwork.size")} />
          </div>
          <div className="border-line mt-5 border-t pt-4">
            <p className="text-ink text-sm font-semibold">{t("overlay.title")}</p>
            <p className="text-muted mb-3 text-[13px]">{t("overlay.hint")}</p>
            <div className="grid gap-4 sm:grid-cols-2">
              <ImagePicker label={t("overlay.front")} current={template.frontOverlay} value={frontOverlay} onChange={setFrontOverlay} aspect="aspect-[816/514]" width="w-full" hint={t("overlay.size")} />
              <ImagePicker label={t("overlay.back")} current={template.backOverlay} value={backOverlay} onChange={setBackOverlay} aspect="aspect-[816/514]" width="w-full" hint={t("overlay.size")} />
            </div>
          </div>
        </Panel>

        <TextPart title={t("parts.holderName")} values={form.front.holderName} onChange={(field) => set("front", "holderName", field)}>
          <NumberField label={t("fields.maxWidth")} hint={t("fields.optional")} value={form.front.holderName.maxWidth} onChange={set("front", "holderName", "maxWidth")} />
          <Field label={t("fields.uppercase")}>
            <div className="flex h-10 items-center">
              <Switch checked={Boolean(form.front.holderName.uppercase)} onChange={set("front", "holderName", "uppercase")} label={t("fields.uppercase")} />
            </div>
          </Field>
        </TextPart>

        <TextPart title={t("parts.cardNumber")} values={form.front.cardNumber} onChange={(field) => set("front", "cardNumber", field)}>
          <NumberField label={t("fields.groupBy")} hint={t("fields.groupByHint")} value={form.front.cardNumber.groupBy} onChange={set("front", "cardNumber", "groupBy")} step={1} />
        </TextPart>

        <TextPart title={t("parts.expiry")} description={t("parts.expiryHint")} values={form.front.expiry} onChange={(field) => set("front", "expiry", field)} />

        <Panel className="p-5">
          <PanelHeader className="mb-4 px-0 pt-0 pb-3" title={t("parts.qr")} description={t("parts.qrHint")} />
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <NumberField label={t("fields.x")} value={form.back.qr.x} onChange={set("back", "qr", "x")} />
            <NumberField label={t("fields.y")} value={form.back.qr.y} onChange={set("back", "qr", "y")} />
            <NumberField label={t("fields.size")} value={form.back.qr.size} onChange={set("back", "qr", "size")} />
            <NumberField label={t("fields.cornerRadius")} value={form.back.qr.cornerRadius} onChange={set("back", "qr", "cornerRadius")} />
            <NumberField label={t("fields.padding")} value={form.back.qr.padding} onChange={set("back", "qr", "padding")} />
            <ColorField label={t("fields.background")} value={form.back.qr.background} onChange={set("back", "qr", "background")} />
          </div>
        </Panel>

        <Panel className="p-5">
          <PanelHeader className="mb-4 px-0 pt-0 pb-3" title={t("photoWindow.title")} description={t("photoWindow.hint")} />
          <div className="grid gap-5 sm:grid-cols-2">
            {["front", "back"].map((side) => {
              const box = form[side].photoWindow;
              const setBox = (value) => setForm((f) => ({ ...f, [side]: { ...f[side], photoWindow: value } }));
              const setField = (field) => (value) => setBox({ ...box, [field]: value });
              return (
                <div key={side} className="flex flex-col gap-3">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-ink text-sm font-semibold">{t(side)}</span>
                    <label className="text-muted flex items-center gap-2 text-[13px]">
                      {t("photoWindow.toggle")}
                      <Switch checked={Boolean(box)} onChange={(on) => setBox(on ? DEFAULT_WINDOWS[side] : null)} label={t("photoWindow.toggleLabel", { side: t(side) })} />
                    </label>
                  </div>
                  {box ? (
                    <div className="grid grid-cols-2 gap-3">
                      <NumberField label={t("fields.x")} value={box.x} onChange={setField("x")} />
                      <NumberField label={t("fields.y")} value={box.y} onChange={setField("y")} />
                      <NumberField label={t("photoWindow.width")} value={box.width} onChange={setField("width")} />
                      <NumberField label={t("photoWindow.height")} value={box.height} onChange={setField("height")} />
                      <NumberField label={t("fields.cornerRadius")} value={box.cornerRadius} onChange={setField("cornerRadius")} />
                    </div>
                  ) : (
                    <p className="text-muted text-[13px]">{t("photoWindow.off")}</p>
                  )}
                </div>
              );
            })}
          </div>
        </Panel>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <Button variant="secondary" onClick={() => setConfirmReset(true)}>
            <RotateCcw className="size-4" aria-hidden />
            {t("reset")}
          </Button>
          <div className="flex items-center gap-3">
            {!layout && <span className="text-danger text-[13px]">{t("invalid")}</span>}
            <Button onClick={save} disabled={!changed || !layout} loading={saving}>
              {t("save")}
            </Button>
          </div>
        </div>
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

/** A text on the card: position, size, spacing, weight and colour (plus `children` for its own settings). */
function TextPart({ title, description, values, onChange, children }) {
  const t = useTranslations("cardDesign");
  return (
    <Panel className="p-5">
      <PanelHeader className="mb-4 px-0 pt-0 pb-3" title={title} description={description} />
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
    </Panel>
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
