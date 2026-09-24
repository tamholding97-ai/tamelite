"use client";

import { useEffect } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useErrorMessage } from "@/hooks/use-error-message";
import { useCreateCardType, useUpdateCardType } from "../hooks/use-card-types";

const EMPTY = { nameEn: "", nameAr: "", descriptionEn: "", descriptionAr: "", price: 0, isActive: true };

/** Add (cardType = null) or edit a card type. */
export function CardTypeDialog({ open, cardType, onClose }) {
  const t = useTranslations();
  const errorMessage = useErrorMessage();
  const create = useCreateCardType();
  const update = useUpdateCardType();
  const mutation = cardType ? update : create;

  const schema = z.object({
    nameEn: z.string().trim().min(1, t("validation.required")).max(60),
    nameAr: z.string().trim().min(1, t("validation.required")).max(60),
    descriptionEn: z.string().trim().max(300),
    descriptionAr: z.string().trim().max(300),
    price: z.coerce.number({ invalid_type_error: t("validation.required") }).min(0, t("validation.min", { min: 0 })),
    isActive: z.boolean(),
  });

  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors },
  } = useForm({ resolver: zodResolver(schema), defaultValues: EMPTY });

  useEffect(() => {
    if (!open) return;
    reset(
      cardType
        ? {
            nameEn: cardType.nameEn,
            nameAr: cardType.nameAr,
            descriptionEn: cardType.descriptionEn,
            descriptionAr: cardType.descriptionAr,
            price: cardType.price,
            isActive: cardType.isActive,
          }
        : EMPTY,
    );
  }, [open, cardType, reset]);

  const close = () => {
    mutation.reset();
    onClose();
  };

  const onSubmit = (values) =>
    mutation.mutate(cardType ? { id: cardType.id, ...values } : values, {
      onSuccess: (saved) => {
        toast.success(t(cardType ? "cardTypes.editDialog.saved" : "cardTypes.add.saved", { name: saved.name }));
        close();
      },
      onError: (error) =>
        setError(error.code === "CARD_TYPE_ALREADY_EXISTS" ? "nameEn" : "root", { message: errorMessage(error) }),
    });

  return (
    <Dialog
      open={open}
      onClose={close}
      title={cardType ? t("cardTypes.editDialog.title", { name: cardType.name }) : t("cardTypes.add.title")}
      closeLabel={t("common.close")}
    >
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="flex flex-col gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("cardTypes.fields.nameEn")} htmlFor="ct-name-en" error={errors.nameEn?.message}>
            <Input id="ct-name-en" dir="ltr" aria-invalid={!!errors.nameEn} {...register("nameEn")} />
          </Field>
          <Field label={t("cardTypes.fields.nameAr")} htmlFor="ct-name-ar" error={errors.nameAr?.message}>
            <Input id="ct-name-ar" dir="rtl" lang="ar" aria-invalid={!!errors.nameAr} {...register("nameAr")} />
          </Field>
        </div>
        <Field
          label={t("cardTypes.fields.price")}
          htmlFor="ct-price"
          error={errors.price?.message}
          hint={t("cardTypes.fields.priceHint")}
        >
          <Input id="ct-price" type="number" min="0" step="1" inputMode="decimal" aria-invalid={!!errors.price} {...register("price")} />
        </Field>
        <Field label={t("cardTypes.fields.descriptionEn")} htmlFor="ct-desc-en" error={errors.descriptionEn?.message}>
          <Input id="ct-desc-en" dir="ltr" {...register("descriptionEn")} />
        </Field>
        <Field label={t("cardTypes.fields.descriptionAr")} htmlFor="ct-desc-ar" error={errors.descriptionAr?.message}>
          <Input id="ct-desc-ar" dir="rtl" lang="ar" {...register("descriptionAr")} />
        </Field>
        <label className="flex items-center gap-2.5 text-sm">
          <input type="checkbox" className="size-4 accent-[var(--color-brand)]" {...register("isActive")} />
          {t("cardTypes.fields.isActive")}
        </label>

        {errors.root && <p role="alert" className="text-sm text-danger">{errors.root.message}</p>}

        <div className="mt-2 flex justify-end gap-2">
          <Button variant="secondary" onClick={close}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" loading={mutation.isPending}>
            {cardType ? t("cardTypes.editDialog.submit") : t("cardTypes.add.submit")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
