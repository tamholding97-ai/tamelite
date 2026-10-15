"use client";

import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useFormatter, useTranslations } from "next-intl";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { GalleryPicker } from "@/components/ui/gallery-picker";
import { ImagePicker } from "@/components/ui/image-picker";
import { BilingualPointsField } from "@/components/ui/bilingual-points-field";
import { controlClass, Input, Select } from "@/components/ui/input";
import { useErrorMessage } from "@/hooks/use-error-message";
import { cn } from "@/lib/cn";
import { attachmentsService, savePicture } from "@/services/attachments.service";
import { usePartnerOptions } from "@/features/partners/hooks/use-partners";
import { useCardTypes } from "@/features/card-types/hooks/use-card-types";
import { useCreateOffer, useUpdateOffer } from "../hooks/use-offers";
import { CardPricesField, cardPriceRows, cardPricesPayload, checkCardPrices } from "./card-prices-field";

const EMPTY = {
  partnerId: "",
  titleEn: "",
  titleAr: "",
  descriptionEn: "",
  descriptionAr: "",
  termsEn: [],
  termsAr: [],
  originalPrice: "",
  validFrom: "",
  validTo: "",
  isActive: true,
  allBranches: true,
  branchIds: [],
};

const toPrice = (v) => (v === "" ? null : Number(v));
// Terms rows (English and Arabic together) without the empty ones, as the two lists the API takes
function bothPoints(en, ar) {
  const rows = Array.from({ length: Math.max(en.length, ar.length) }, (_, i) => [(en[i] ?? "").trim(), (ar[i] ?? "").trim()]).filter(([e, a]) => e || a);
  return { termsEn: rows.map(([e]) => e), termsAr: rows.map(([, a]) => a) };
}

/**
 * Add (offer = null) or edit an offer: its partner (the offer is in the categories of the partner's
 * branches it's valid at), texts in both languages, the original price and each card type's discount
 * (a percent or the price to pay; card types not ticked see it locked), dates, a cover picture and more pictures.
 */
/** `lockPartner`: the partner ({ id, name }) when opened from its (or a branch's) page: fixed and shown read-only. */
export function OfferDialog({ open, offer, defaults, lockPartner = null, onClose }) {
  const t = useTranslations();
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  const queryClient = useQueryClient();
  const create = useCreateOffer();
  const update = useUpdateOffer();
  const mutation = offer ? update : create;
  const { data: partners } = usePartnerOptions({ enabled: open });
  const [cover, setCover] = useState({});
  const [gallery, setGallery] = useState({ add: [], remove: [] });
  const [savingPictures, setSavingPictures] = useState(false);
  // The price per card type (its own state: a table of rows)
  const { data: cardTypes } = useCardTypes({ includeInactive: true, enabled: open });
  const [cardRows, setCardRows] = useState([]);
  const [cardError, setCardError] = useState(null);

  const price = z
    .string()
    .trim()
    .refine((v) => v === "" || (/^\d+(\.\d{1,2})?$/.test(v) && Number(v) <= 99_999_999), t("offers.fields.priceInvalid"));
  // Terms and conditions: points; empty ones are dropped when saving
  const terms = z
    .array(z.string())
    .refine((list) => list.every((p) => p.trim().length <= 300), t("offers.fields.termTooLong", { max: 300 }))
    .refine((list) => list.filter((p) => p.trim()).length <= 20, t("offers.fields.termsTooMany", { max: 20 }));
  const schema = z
    .object({
      partnerId: z.string().min(1, t("offers.fields.partnerRequired")),
      titleEn: z
        .string()
        .trim()
        .min(1, t("validation.required"))
        .max(120, t("validation.maxLength", { max: 120 })),
      titleAr: z
        .string()
        .trim()
        .min(1, t("validation.required"))
        .max(120, t("validation.maxLength", { max: 120 })),
      descriptionEn: z
        .string()
        .trim()
        .max(2000, t("validation.maxLength", { max: 2000 })),
      descriptionAr: z
        .string()
        .trim()
        .max(2000, t("validation.maxLength", { max: 2000 })),
      termsEn: terms,
      termsAr: terms,
      originalPrice: price,
      validFrom: z.string(),
      validTo: z.string(),
      isActive: z.boolean(),
      allBranches: z.boolean(),
      branchIds: z.array(z.string()),
    })
    .superRefine((v, ctx) => {
      // Each point in both languages (the two lists stay in step: point 3 in English is point 3 in Arabic)
      const half = Array.from({ length: Math.max(v.termsEn.length, v.termsAr.length) }, (_, i) => i).find(
        (i) => !(v.termsEn[i] ?? "").trim() !== !(v.termsAr[i] ?? "").trim(),
      );
      if (half !== undefined)
        ctx.addIssue({
          code: "custom",
          path: ["termsEn"],
          message: t("offers.fields.termBothLanguages", { n: half + 1 }),
        });
      if (!v.allBranches && v.branchIds.length === 0)
        ctx.addIssue({
          code: "custom",
          path: ["branchIds"],
          message: t("offers.fields.branchesRequired"),
        });
      if (v.originalPrice !== "" && Number(v.originalPrice) <= 0) {
        ctx.addIssue({
          code: "custom",
          path: ["originalPrice"],
          message: t("offers.fields.priceInvalid"),
        });
      }
      if (v.validFrom && v.validTo && v.validTo < v.validFrom)
        ctx.addIssue({
          code: "custom",
          path: ["validTo"],
          message: t("offers.fields.datesInvalid"),
        });
    });
  const {
    register,
    handleSubmit,
    reset,
    setError,
    setValue,
    watch,
    formState: { errors },
  } = useForm({ resolver: zodResolver(schema), defaultValues: EMPTY });

  useEffect(() => {
    if (!open) return;
    reset(
      offer
        ? {
            partnerId: offer.partner.id,
            titleEn: offer.titleEn,
            titleAr: offer.titleAr,
            descriptionEn: offer.descriptionEn,
            descriptionAr: offer.descriptionAr,
            termsEn: offer.termsEn,
            termsAr: offer.termsAr,
            originalPrice: offer.originalPrice === null ? "" : String(offer.originalPrice),
            validFrom: offer.validFrom ?? "",
            validTo: offer.validTo ?? "",
            isActive: offer.isActive,
            allBranches: offer.allBranches,
            branchIds: offer.branches.map((b) => b.id),
          }
        : { ...EMPTY, ...defaults },
    );
    setCover({});
    setGallery({ add: [], remove: [] });
    setCardError(null);
  }, [open, offer, defaults, reset]);
  // The table is filled once the card types are there
  useEffect(() => {
    if (open && cardTypes) setCardRows(cardPriceRows(cardTypes, offer));
  }, [open, offer, cardTypes]);

  const [original, chosenPartner, allBranches, branchIds, termsEn, termsAr] = watch([
    "originalPrice",
    "partnerId",
    "allBranches",
    "branchIds",
    "termsEn",
    "termsAr",
  ]);

  // Partners to choose from: active ones, plus the offer's current one
  const partnerOptions = [...(partners ?? [])];
  if (offer && !partnerOptions.some((p) => p.id === offer.partner.id)) partnerOptions.unshift({ id: offer.partner.id, name: offer.partner.name });
  // The chosen partner's open branches, plus any closed one the offer still has
  const branchOptions = [...(partners?.find((p) => p.id === chosenPartner)?.branches ?? [])];
  if (offer && chosenPartner === offer.partner.id) {
    for (const b of offer.branches) if (!branchOptions.some((o) => o.id === b.id)) branchOptions.push({ ...b, closed: true });
  }
  const toggleBranch = (id) => setValue("branchIds", branchIds.includes(id) ? branchIds.filter((b) => b !== id) : [...branchIds, id], { shouldValidate: true });

  const close = () => {
    mutation.reset();
    onClose();
  };
  const onSubmit = (values) => {
    const problem = checkCardPrices(cardRows, values.originalPrice, t);
    if (problem) return setCardError(problem);
    setCardError(null);
    const payload = {
      ...values,
      // Rows with neither language are dropped (a half-filled one is stopped by the check above)
      ...bothPoints(values.termsEn, values.termsAr),
      originalPrice: toPrice(values.originalPrice),
      cardPrices: cardPricesPayload(cardRows, values.originalPrice),
      validFrom: values.validFrom || null,
      validTo: values.validTo || null,
      branchIds: values.allBranches ? [] : values.branchIds,
    };
    mutation.mutate(offer ? { id: offer.id, ...payload } : payload, {
      onSuccess: async (saved) => {
        setSavingPictures(true);
        try {
          await savePicture({
            ownerType: "offer",
            ownerId: saved.id,
            purpose: "cover",
            current: offer?.cover,
            choice: cover,
          });
          for (const id of gallery.remove) await attachmentsService.remove(id);
          for (const file of gallery.add)
            await attachmentsService.upload({
              ownerType: "offer",
              ownerId: saved.id,
              purpose: "gallery",
              file,
            });
          toast.success(t(offer ? "offers.editDialog.saved" : "offers.add.saved", { name: saved.title }));
          close();
        } catch (error) {
          setError("root", { message: t("pictures.saveFailed", { reason: errorMessage(error) }) });
        } finally {
          setSavingPictures(false);
          queryClient.invalidateQueries({ queryKey: ["offers"] });
        }
      },
      onError: (error) => setError("root", { message: errorMessage(error) }),
    });
  };

  const textarea = cn(controlClass, "h-auto min-h-16 py-2");

  return (
    <Dialog
      open={open}
      onClose={close}
      title={offer ? t("offers.editDialog.title", { name: offer.title }) : t("offers.add.title")}
      description={offer ? undefined : t("offers.add.description")}
      closeLabel={t("common.close")}
      wide
    >
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="flex max-h-[72vh] flex-col gap-4 overflow-y-auto pe-1 relative">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label={t("offers.fields.partner")}
            htmlFor="offer-partner"
            error={errors.partnerId?.message}
            hint={t("offers.fields.partnerHint")}
            className="sm:col-span-2"
          >
            {lockPartner ? (
              <Input id="offer-partner" value={lockPartner.name} readOnly aria-readonly className="bg-paper text-muted cursor-default" />
            ) : (
              <Select id="offer-partner" aria-invalid={!!errors.partnerId} {...register("partnerId", { onChange: () => setValue("branchIds", []) })}>
                <option value="">{t("offers.fields.choosePartner")}</option>
                {partnerOptions.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label={t("offers.fields.titleEn")} htmlFor="offer-title-en" error={errors.titleEn?.message}>
            <Input
              id="offer-title-en"
              dir="ltr"
              placeholder="Buy 1 All-You-Can-Eat Sushi, Get 1 Free"
              aria-invalid={!!errors.titleEn}
              {...register("titleEn")}
            />
          </Field>
          <Field label={t("offers.fields.titleAr")} htmlFor="offer-title-ar" error={errors.titleAr?.message}>
            <Input id="offer-title-ar" dir="rtl" lang="ar" aria-invalid={!!errors.titleAr} {...register("titleAr")} />
          </Field>
          <Field label={t("offers.fields.descriptionEn")} htmlFor="offer-desc-en" error={errors.descriptionEn?.message}>
            <textarea id="offer-desc-en" dir="ltr" rows={3} className={textarea} {...register("descriptionEn")} />
          </Field>
          <Field label={t("offers.fields.descriptionAr")} htmlFor="offer-desc-ar" error={errors.descriptionAr?.message}>
            <textarea id="offer-desc-ar" dir="rtl" lang="ar" rows={3} className={textarea} {...register("descriptionAr")} />
          </Field>
          <BilingualPointsField
            label={t("offers.fields.terms")}
            hint={t("offers.fields.termsHint")}
            en={termsEn}
            ar={termsAr}
            onChange={(en, ar) => {
              const again = Boolean(errors.termsEn || errors.termsAr);
              setValue("termsEn", en, { shouldValidate: again });
              setValue("termsAr", ar, { shouldValidate: again });
            }}
            error={errors.termsEn?.message ?? errors.termsAr?.message}
            labels={{ en: t("offers.fields.english"), ar: t("offers.fields.arabic") }}
            addLabel={t("offers.fields.addTerm")}
            pointLabel={(n, language) => t("offers.fields.termPointIn", { n, language })}
            removeLabel={(n) => t("offers.fields.removeTerm", { n })}
            placeholders={{ en: "Dine-in only", ar: "داخل المطعم فقط" }}
            className="sm:col-span-2"
          />
        </div>

        {chosenPartner && (
          <fieldset className="flex flex-col gap-2">
            <legend className="text-ink mb-1 text-sm font-medium">{t("offers.fields.where")}</legend>
            <label className="flex items-center gap-2.5 text-sm">
              <input
                type="radio"
                className="size-4 accent-[var(--color-brand)]"
                checked={allBranches}
                onChange={() => setValue("allBranches", true, { shouldValidate: true })}
              />
              {t("offers.fields.allBranches")}
              <span className="text-muted text-[13px]">
                {t("offers.fields.branchCount", {
                  count: branchOptions.filter((b) => !b.closed).length,
                })}
              </span>
            </label>
            <label className="flex items-center gap-2.5 text-sm">
              <input
                type="radio"
                className="size-4 accent-[var(--color-brand)]"
                checked={!allBranches}
                disabled={branchOptions.length === 0}
                onChange={() => setValue("allBranches", false, { shouldValidate: true })}
              />
              {t("offers.fields.someBranches")}
            </label>
            {!allBranches && (
              <div className="ms-7 flex flex-wrap gap-2" role="group" aria-label={t("offers.fields.someBranches")}>
                {branchOptions.map((b) => {
                  const on = branchIds.includes(b.id);
                  return (
                    <label
                      key={b.id}
                      className={cn(
                        "flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 text-sm",
                        on ? "border-brand bg-brand-soft/50" : "border-line",
                      )}
                    >
                      <input type="checkbox" className="size-4 accent-[var(--color-brand)]" checked={on} onChange={() => toggleBranch(b.id)} />
                      {b.name}
                      {b.closed && <span className="text-muted text-xs">{t("offers.fields.closedBranch")}</span>}
                    </label>
                  );
                })}
              </div>
            )}
            {errors.branchIds && (
              <p role="alert" className="text-danger ms-7 text-[13px]">
                {errors.branchIds.message}
              </p>
            )}
            {branchOptions.length === 0 && <p className="text-muted text-[13px]">{t("offers.fields.noBranches")}</p>}
          </fieldset>
        )}

        <fieldset className="flex flex-col gap-2">
          <legend className="text-ink mb-1 text-sm font-medium">{t("offers.fields.prices")}</legend>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label={t("offers.fields.originalPrice")} htmlFor="offer-original" error={errors.originalPrice?.message} hint={t("offers.cardPrices.originalHint")}>
              <Input id="offer-original" dir="ltr" inputMode="decimal" placeholder="100" aria-invalid={!!errors.originalPrice} {...register("originalPrice")} />
            </Field>
          </div>
          <CardPricesField rows={cardRows} onChange={setCardRows} original={/^\d+(\.\d{1,2})?$/.test(original ?? "") ? original : ""} error={cardError} />
        </fieldset>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("offers.fields.validFrom")} htmlFor="offer-from" error={errors.validFrom?.message} hint={t("offers.fields.validFromHint")}>
            <Input id="offer-from" type="date" {...register("validFrom")} />
          </Field>
          <Field label={t("offers.fields.validTo")} htmlFor="offer-to" error={errors.validTo?.message} hint={t("offers.fields.validToHint")}>
            <Input id="offer-to" type="date" aria-invalid={!!errors.validTo} {...register("validTo")} />
          </Field>
        </div>

        <ImagePicker label={t("offers.fields.cover")} hint={t("offers.fields.coverHint")} current={offer?.cover} value={cover} onChange={setCover} />
        <GalleryPicker label={t("offers.fields.gallery")} current={offer?.gallery ?? []} value={gallery} onChange={setGallery} />

        <label className="flex items-center gap-2.5 text-sm">
          <input type="checkbox" className="size-4 accent-[var(--color-brand)]" {...register("isActive")} />
          {t("offers.fields.isActive")}
        </label>

        {errors.root && (
          <p role="alert" className="text-danger text-sm">
            {errors.root.message}
          </p>
        )}
        <div className="bg-surface sticky bottom-0 mt-2 flex justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={close}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" loading={mutation.isPending || savingPictures}>
            {offer ? t("offers.editDialog.submit") : t("offers.add.submit")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
