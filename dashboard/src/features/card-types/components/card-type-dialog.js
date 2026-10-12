"use client";

import { useEffect, useRef } from "react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";
import { Check, ExternalLink, ImageOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { controlClass, Input } from "@/components/ui/input";
import { useErrorMessage } from "@/hooks/use-error-message";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/cn";
import { usePeriods } from "@/features/periods/hooks/use-periods";
import { CARD_ROUNDED } from "@/features/card-design/components/card-preview";
import { useCreateCardType, useUpdateCardType } from "../hooks/use-card-types";
import { EmojiPicker } from "./emoji-picker";
import { CARD_COLORS, PLAN_ICONS, discounted } from "./plan-style";
import { PriceTable } from "./price-table";

const EMPTY = {
  nameEn: "",
  nameAr: "",
  taglineEn: "",
  taglineAr: "",
  descriptionEn: "",
  descriptionAr: "",
  isFree: false,
  prices: [],
  icon: "",
  cardColor: CARD_COLORS[0],
  isPopular: false,
  isActive: true,
  priority: "",
};

/**
 * One row per active period (Administration -> Periods), filled from the card type's prices: offered
 * or not, the actual price, discount % and the discounted price.
 */
function priceRows(periods, cardType) {
  return periods.map((period) => {
    const current = cardType?.prices?.find((p) => p.periodKey === period.key);
    return {
      periodKey: period.key,
      name: period.name,
      offered: Boolean(current),
      price: current ? String(current.price) : "",
      discountPercent: current ? String(current.discountPercent) : "0",
      finalPrice: current ? String(discounted(current.price, current.discountPercent)) : "",
    };
  });
}

/** Add (cardType = null) or edit a card type, with everything the Subscription Plans page shows. */
export function CardTypeDialog({ open, cardType, onClose }) {
  const t = useTranslations();
  const errorMessage = useErrorMessage();
  const create = useCreateCardType();
  const update = useUpdateCardType();
  const [confirm, confirmDialog] = useConfirm();
  const mutation = cardType ? update : create;
  const queryClient = useQueryClient();
  const { data: allPeriods, isSuccess: periodsReady } = usePeriods({ enabled: open });
  const periods = (allPeriods ?? []).filter((p) => p.isActive && !p.isSystem);

  const row = z.object({
    periodKey: z.string(),
    name: z.string(),
    offered: z.boolean(),
    price: z.string(),
    discountPercent: z.string(),
    finalPrice: z.string(),
  });
  const schema = z.object({
    nameEn: z.string().trim().min(1, t("validation.required")).max(60),
    nameAr: z.string().trim().min(1, t("validation.required")).max(60),
    taglineEn: z.string().trim().max(80, t("validation.maxLength", { max: 80 })),
    taglineAr: z.string().trim().max(80, t("validation.maxLength", { max: 80 })),
    descriptionEn: z.string().trim().max(600, t("validation.maxLength", { max: 600 })),
    descriptionAr: z.string().trim().max(600, t("validation.maxLength", { max: 600 })),
    isFree: z.boolean(),
    prices: z.array(row),
    icon: z.string().max(16),
    cardColor: z.string(),
    isPopular: z.boolean(),
    isActive: z.boolean(),
    priority: z.string().trim().refine((v) => v === "" || (/^\d+$/.test(v) && Number(v) >= 1 && Number(v) <= 1000), t("cardTypes.fields.priorityInvalid")),
  }).superRefine((values, ctx) => {
    if (values.isFree) return;
    const offered = values.prices.map((p, i) => [p, i]).filter(([p]) => p.offered);
    if (offered.length === 0) ctx.addIssue({ code: "custom", path: ["prices"], message: t("cardTypes.pricing.needOne") });
    for (const [p, i] of offered) {
      const price = Number(p.price);
      const percent = Number(p.discountPercent || 0);
      if (p.price.trim() === "" || !(price >= 0)) ctx.addIssue({ code: "custom", path: ["prices", i, "price"], message: t("cardTypes.pricing.priceInvalid") });
      if (!(percent >= 0 && percent <= 100)) ctx.addIssue({ code: "custom", path: ["prices", i, "discountPercent"], message: t("cardTypes.pricing.discountInvalid") });
      if (p.finalPrice.trim() !== "" && Number(p.finalPrice) > price) ctx.addIssue({ code: "custom", path: ["prices", i, "finalPrice"], message: t("cardTypes.pricing.finalTooHigh") });
    }
  });

  const {
    register,
    control,
    handleSubmit,
    reset,
    setError,
    setValue,
    watch,
    formState: { errors },
  } = useForm({ resolver: zodResolver(schema), defaultValues: EMPTY });

  // Filled when opened. The price table (a row per period) is filled once the periods are there,
  // without touching what was already typed, and not again when the periods list refreshes.
  const pricesFilled = useRef(false);
  useEffect(() => {
    if (!open) return;
    pricesFilled.current = periodsReady;
    const prices = periodsReady ? priceRows(periods, cardType) : [];
    reset(
      cardType
        ? {
            nameEn: cardType.nameEn,
            nameAr: cardType.nameAr,
            taglineEn: cardType.taglineEn ?? "",
            taglineAr: cardType.taglineAr ?? "",
            descriptionEn: cardType.descriptionEn,
            descriptionAr: cardType.descriptionAr,
            isFree: Boolean(cardType.isFree),
            prices,
            icon: cardType.icon ?? "",
            cardColor: cardType.cardColor ?? CARD_COLORS[0],
            isPopular: Boolean(cardType.isPopular),
            isActive: cardType.isActive,
            priority: cardType.priority ? String(cardType.priority) : "",
          }
        : { ...EMPTY, prices },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when opened or the card type changes
  }, [open, cardType, reset]);
  useEffect(() => {
    if (!open || !periodsReady || pricesFilled.current) return;
    pricesFilled.current = true;
    setValue("prices", priceRows(periods, cardType));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- periods is derived from allPeriods
  }, [open, periodsReady]);

  const close = () => {
    mutation.reset();
    onClose();
  };

  const onSubmit = async (values) => {
    if (!(await confirm({ title: t(cardType ? "confirm.cardTypeEdit.title" : "confirm.cardTypeAdd.title", { name: values.nameEn }), description: t(cardType ? "confirm.cardTypeEdit.description" : "confirm.cardTypeAdd.description"), confirmLabel: t("common.saveChanges") }))) return;
    // Only the offered periods are sent; the others are no longer offered
    const prices = values.isFree
      ? []
      : values.prices
          .filter((p) => p.offered)
          .map((p) => ({ periodKey: p.periodKey, price: Number(p.price), discountPercent: Number(p.discountPercent || 0) }));
    // Empty priority on a new card type: above every other one
    const { priority, ...rest } = values;
    const payload = { ...rest, prices, ...(priority !== "" ? { priority: Number(priority) } : {}) };
    mutation.mutate(cardType ? { id: cardType.id, ...payload } : payload, {
      onSuccess: (saved) => {
        // A card type made paid (or free) gains (or loses) its Card Design
        queryClient.invalidateQueries({ queryKey: ["card-templates"] });
        toast.success(t(cardType ? "cardTypes.editDialog.saved" : "cardTypes.add.saved", { name: saved.name }));
        close();
      },
      onError: (error) =>
        setError(
          error.code === "CARD_TYPE_ALREADY_EXISTS" ? "nameEn" : ["PRICE_REQUIRED", "PERIOD_NOT_FOUND"].includes(error.code) ? "prices" : "root",
          { message: errorMessage(error) },
        ),
    });
  };

  const isFree = watch("isFree");
  const rows = watch("prices") ?? [];
  const textarea = cn(controlClass, "h-auto min-h-20 py-2");

  return (
    <Dialog
      open={open}
      onClose={close}
      title={cardType ? t("cardTypes.editDialog.title", { name: cardType.name }) : t("cardTypes.add.title")}
      closeLabel={t("common.close")}
      wide
    >
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="flex max-h-[70vh] flex-col gap-4 overflow-y-auto pe-1 relative">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("cardTypes.fields.nameEn")} htmlFor="ct-name-en" error={errors.nameEn?.message}>
            <Input id="ct-name-en" dir="ltr" aria-invalid={!!errors.nameEn} {...register("nameEn")} />
          </Field>
          <Field label={t("cardTypes.fields.nameAr")} htmlFor="ct-name-ar" error={errors.nameAr?.message}>
            <Input id="ct-name-ar" dir="rtl" lang="ar" aria-invalid={!!errors.nameAr} {...register("nameAr")} />
          </Field>
          <Field label={t("cardTypes.fields.taglineEn")} htmlFor="ct-tag-en" error={errors.taglineEn?.message}>
            <Input id="ct-tag-en" dir="ltr" placeholder="Full access, smarter savings" {...register("taglineEn")} />
          </Field>
          <Field label={t("cardTypes.fields.taglineAr")} htmlFor="ct-tag-ar" error={errors.taglineAr?.message}>
            <Input id="ct-tag-ar" dir="rtl" lang="ar" {...register("taglineAr")} />
          </Field>
        </div>

        <fieldset className="flex flex-col gap-2.5">
          <legend className="text-ink mb-1 text-sm font-medium">{t("cardTypes.pricing.title")}</legend>
          <label className="flex items-center gap-2.5 text-sm">
            <input id="ct-free" type="checkbox" className="size-4 accent-[var(--color-brand)]" {...register("isFree")} />
            {t("cardTypes.pricing.isFree")}
          </label>
          {isFree ? (
            <p className="border-line bg-paper/60 text-muted rounded-[var(--radius-control)] border px-3 py-2 text-sm">
              {t("cardTypes.pricing.freeHint")}
            </p>
          ) : (
            <>
              <p className="text-muted text-[13px]">{t("cardTypes.pricing.hint")}</p>
              <PriceTable rows={rows} register={register} setValue={setValue} errors={errors.prices} />
            </>
          )}
          {!isFree && (errors.prices?.message || errors.prices?.root?.message) && (
            <p role="alert" className="text-danger text-[13px]">
              {errors.prices.message || errors.prices.root.message}
            </p>
          )}
        </fieldset>

        <Field label={t("cardTypes.fields.descriptionEn")} htmlFor="ct-desc-en" error={errors.descriptionEn?.message}>
          <textarea id="ct-desc-en" dir="ltr" rows={3} className={textarea} {...register("descriptionEn")} />
        </Field>
        <Field label={t("cardTypes.fields.descriptionAr")} htmlFor="ct-desc-ar" error={errors.descriptionAr?.message}>
          <textarea id="ct-desc-ar" dir="rtl" lang="ar" rows={3} className={textarea} {...register("descriptionAr")} />
        </Field>

        <Field label={t("cardTypes.fields.icon")} htmlFor="ct-icon">
          <Controller
            name="icon"
            control={control}
            render={({ field }) => (
              <EmojiPicker id="ct-icon" value={field.value} onChange={field.onChange} options={PLAN_ICONS} label={t("cardTypes.fields.icon")} />
            )}
          />
        </Field>
        <Field label={t("cardTypes.fields.cardColor")}>
          <Controller
            name="cardColor"
            control={control}
            render={({ field }) => (
              <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t("cardTypes.fields.cardColor")}>
                {CARD_COLORS.map((color) => (
                  <button
                    key={color}
                    type="button"
                    role="radio"
                    aria-checked={field.value === color}
                    aria-label={color}
                    onClick={() => field.onChange(color)}
                    className="grid size-8 cursor-pointer place-items-center rounded-full ring-offset-2 transition-shadow focus-visible:ring-2"
                    style={{ background: `linear-gradient(135deg, ${color}, #0b1b22)`, boxShadow: field.value === color ? `0 0 0 2px #fff, 0 0 0 4px ${color}` : undefined }}
                  >
                    {field.value === color && <Check className="size-4 text-white" aria-hidden />}
                  </button>
                ))}
              </div>
            )}
          />
        </Field>

        {/* The card's pictures are managed in Card Design (paid cards only: a free card has no physical card) */}
        {cardType && !cardType.isFree && !isFree && (
          <div className="border-line flex flex-col gap-3 rounded-xl border p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-ink text-sm font-medium">{t("cardTypes.artwork.title")}</p>
              <Link href={`/card-design?type=${cardType.key}`} className="text-brand inline-flex items-center gap-1 text-sm font-semibold hover:underline">
                {t("cardTypes.artwork.editInDesign")}
                <ExternalLink className="size-3.5" aria-hidden />
              </Link>
            </div>
            <div className="grid grid-cols-2 gap-3">
              {[cardType.frontImage, cardType.backImage].map((picture, i) => (
                <div key={i} className={cn("bg-paper relative grid aspect-[816/514] place-items-center overflow-hidden", CARD_ROUNDED)}>
                  {picture?.urls?.small ? (
                    // eslint-disable-next-line @next/next/no-img-element -- uploaded pictures come from the API's media address
                    <img src={picture.urls.medium ?? picture.urls.small} alt={t(i ? "cardTypes.artwork.back" : "cardTypes.artwork.front")} className="absolute inset-0 size-full object-cover" />
                  ) : (
                    <ImageOff className="text-muted size-5" aria-label={t("cardTypes.artwork.none")} />
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        <Field label={t("cardTypes.fields.priority")} htmlFor="ct-priority" hint={t("cardTypes.fields.priorityHint")} error={errors.priority?.message}>
          <Input id="ct-priority" type="number" min={1} max={1000} inputMode="numeric" dir="ltr" className="w-32" placeholder={cardType ? undefined : t("cardTypes.fields.priorityNew")} aria-invalid={!!errors.priority} {...register("priority")} />
        </Field>

        <label className="flex items-center gap-2.5 text-sm">
          <input type="checkbox" className="size-4 accent-[var(--color-brand)]" {...register("isPopular")} />
          {t("cardTypes.fields.isPopular")}
        </label>
        <label className="flex items-center gap-2.5 text-sm">
          <input type="checkbox" className="size-4 accent-[var(--color-brand)]" {...register("isActive")} />
          {t("cardTypes.fields.isActive")}
        </label>

        {errors.root && <p role="alert" className="text-sm text-danger">{errors.root.message}</p>}

        <div className="sticky bottom-0 mt-2 flex justify-end gap-2 bg-surface pt-2">
          <Button variant="secondary" onClick={close}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" loading={mutation.isPending}>
            {cardType ? t("cardTypes.editDialog.submit") : t("cardTypes.add.submit")}
          </Button>
        </div>
      </form>
      {confirmDialog}
    </Dialog>
  );
}
