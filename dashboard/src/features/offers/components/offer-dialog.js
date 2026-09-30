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
import { PointsField } from "@/components/ui/points-field";
import { controlClass, Input, Select } from "@/components/ui/input";
import { useErrorMessage } from "@/hooks/use-error-message";
import { cn } from "@/lib/cn";
import { attachmentsService, savePicture } from "@/services/attachments.service";
import { usePartnerOptions } from "@/features/partners/hooks/use-partners";
import { useCreateOffer, useUpdateOffer } from "../hooks/use-offers";

const EMPTY = {
  partnerId: "",
  titleEn: "",
  titleAr: "",
  descriptionEn: "",
  descriptionAr: "",
  termsEn: [],
  termsAr: [],
  originalPrice: "",
  offerPrice: "",
  validFrom: "",
  validTo: "",
  isActive: true,
  allBranches: true,
  branchIds: [],
};

const toPrice = (v) => (v === "" ? null : Number(v));
const points = (list) => list.map((p) => p.trim()).filter(Boolean);

/**
 * Add (offer = null) or edit an offer: its partner (the offer is in the categories of the partner's
 * branches it's valid at), texts in both languages, prices
 * (both or neither; the saving is worked out), dates, a cover picture and more pictures.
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
      offerPrice: price,
      validFrom: z.string(),
      validTo: z.string(),
      isActive: z.boolean(),
      allBranches: z.boolean(),
      branchIds: z.array(z.string()),
    })
    .superRefine((v, ctx) => {
      if (!v.allBranches && v.branchIds.length === 0)
        ctx.addIssue({
          code: "custom",
          path: ["branchIds"],
          message: t("offers.fields.branchesRequired"),
        });
      if ((v.originalPrice === "") !== (v.offerPrice === "")) {
        ctx.addIssue({
          code: "custom",
          path: [v.originalPrice === "" ? "originalPrice" : "offerPrice"],
          message: t("offers.fields.pricesBoth"),
        });
      } else if (v.originalPrice !== "" && Number(v.originalPrice) <= 0) {
        ctx.addIssue({
          code: "custom",
          path: ["originalPrice"],
          message: t("offers.fields.priceInvalid"),
        });
      } else if (v.originalPrice !== "" && Number(v.offerPrice) > Number(v.originalPrice)) {
        ctx.addIssue({
          code: "custom",
          path: ["offerPrice"],
          message: t("offers.fields.priceAboveOriginal"),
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
            offerPrice: offer.offerPrice === null ? "" : String(offer.offerPrice),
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
  }, [open, offer, defaults, reset]);

  const [original, offerPrice, chosenPartner, allBranches, branchIds, termsEn, termsAr] = watch([
    "originalPrice",
    "offerPrice",
    "partnerId",
    "allBranches",
    "branchIds",
    "termsEn",
    "termsAr",
  ]);
  const termsProps = {
    addLabel: t("offers.fields.addTerm"),
    pointLabel: (n) => t("offers.fields.termPoint", { n }),
    removeLabel: (n) => t("offers.fields.removeTerm", { n }),
  };
  const savings = original !== "" && offerPrice !== "" && Number(offerPrice) <= Number(original) ? Number(original) - Number(offerPrice) : null;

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
    const payload = {
      ...values,
      termsEn: points(values.termsEn),
      termsAr: points(values.termsAr),
      originalPrice: toPrice(values.originalPrice),
      offerPrice: toPrice(values.offerPrice),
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
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="flex max-h-[72vh] flex-col gap-4 overflow-y-auto pe-1">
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
          <PointsField
            label={t("offers.fields.termsEn")}
            hint={t("offers.fields.termsHint")}
            value={termsEn}
            onChange={(v) => setValue("termsEn", v, { shouldValidate: Boolean(errors.termsEn) })}
            error={errors.termsEn?.message}
            dir="ltr"
            placeholder="Dine-in only"
            {...termsProps}
          />
          <PointsField
            label={t("offers.fields.termsAr")}
            hint={t("offers.fields.termsHint")}
            value={termsAr}
            onChange={(v) => setValue("termsAr", v, { shouldValidate: Boolean(errors.termsAr) })}
            error={errors.termsAr?.message}
            dir="rtl"
            lang="ar"
            {...termsProps}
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
            <Field label={t("offers.fields.originalPrice")} htmlFor="offer-original" error={errors.originalPrice?.message}>
              <Input id="offer-original" dir="ltr" inputMode="decimal" placeholder="199" aria-invalid={!!errors.originalPrice} {...register("originalPrice")} />
            </Field>
            <Field label={t("offers.fields.offerPrice")} htmlFor="offer-price" error={errors.offerPrice?.message}>
              <Input id="offer-price" dir="ltr" inputMode="decimal" placeholder="60" aria-invalid={!!errors.offerPrice} {...register("offerPrice")} />
            </Field>
            <div className="flex flex-col justify-end pb-2 text-sm">
              {savings !== null && (
                <span className="text-success font-semibold">
                  {t("offers.save", {
                    amount: format.number(savings, {
                      style: "currency",
                      currency: "QAR",
                      maximumFractionDigits: 2,
                    }),
                  })}
                </span>
              )}
            </div>
          </div>
          <p className="text-muted text-[13px]">{t("offers.fields.pricesHint")}</p>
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
