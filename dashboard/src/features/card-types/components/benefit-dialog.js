"use client";

import { useEffect } from "react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useErrorMessage } from "@/hooks/use-error-message";
import { useAddBenefit, useUpdateBenefit } from "../hooks/use-card-types";
import { EmojiPicker } from "./emoji-picker";
import { BENEFIT_ICONS } from "./plan-style";

const EMPTY = { icon: "", titleEn: "", titleAr: "", detailEn: "", detailAr: "" };

/** Add a benefit to a plan (`benefit` = null) or edit one. `plan` is the card type it belongs to. */
export function BenefitDialog({ open, plan, benefit, onClose }) {
  const t = useTranslations();
  const errorMessage = useErrorMessage();
  const add = useAddBenefit();
  const update = useUpdateBenefit();
  const mutation = benefit ? update : add;

  const schema = z.object({
    icon: z.string().max(16),
    titleEn: z.string().trim().min(1, t("validation.required")).max(80, t("validation.maxLength", { max: 80 })),
    titleAr: z.string().trim().min(1, t("validation.required")).max(80, t("validation.maxLength", { max: 80 })),
    detailEn: z.string().trim().max(160, t("validation.maxLength", { max: 160 })),
    detailAr: z.string().trim().max(160, t("validation.maxLength", { max: 160 })),
  });
  const {
    register,
    control,
    handleSubmit,
    reset,
    setError,
    formState: { errors },
  } = useForm({ resolver: zodResolver(schema), defaultValues: EMPTY });

  useEffect(() => {
    if (!open) return;
    reset(
      benefit
        ? { icon: benefit.icon, titleEn: benefit.titleEn, titleAr: benefit.titleAr, detailEn: benefit.detailEn, detailAr: benefit.detailAr }
        : EMPTY,
    );
  }, [open, benefit, reset]);

  const close = () => {
    mutation.reset();
    onClose();
  };

  const onSubmit = (values) =>
    mutation.mutate(benefit ? { id: benefit.id, ...values } : { cardTypeId: plan.id, ...values }, {
      onSuccess: (saved) => {
        toast.success(t(benefit ? "plans.benefit.saved" : "plans.benefit.added", { title: saved.title }));
        close();
      },
      onError: (error) => setError("root", { message: errorMessage(error) }),
    });

  return (
    <Dialog
      open={open}
      onClose={close}
      title={benefit ? t("plans.benefit.editTitle") : t("plans.benefit.addTitle", { plan: plan?.name ?? "" })}
      closeLabel={t("common.close")}
      wide
    >
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="flex flex-col gap-4">
        <Field label={t("plans.benefit.icon")} htmlFor="bf-icon">
          <Controller
            name="icon"
            control={control}
            render={({ field }) => (
              <EmojiPicker id="bf-icon" value={field.value} onChange={field.onChange} options={BENEFIT_ICONS} label={t("plans.benefit.icon")} />
            )}
          />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("plans.benefit.titleEn")} htmlFor="bf-title-en" error={errors.titleEn?.message}>
            <Input id="bf-title-en" dir="ltr" placeholder="Full Network Access" aria-invalid={!!errors.titleEn} {...register("titleEn")} />
          </Field>
          <Field label={t("plans.benefit.titleAr")} htmlFor="bf-title-ar" error={errors.titleAr?.message}>
            <Input id="bf-title-ar" dir="rtl" lang="ar" aria-invalid={!!errors.titleAr} {...register("titleAr")} />
          </Field>
          <Field label={t("plans.benefit.detailEn")} htmlFor="bf-detail-en" error={errors.detailEn?.message}>
            <Input id="bf-detail-en" dir="ltr" placeholder="All 200+ partner locations" {...register("detailEn")} />
          </Field>
          <Field label={t("plans.benefit.detailAr")} htmlFor="bf-detail-ar" error={errors.detailAr?.message}>
            <Input id="bf-detail-ar" dir="rtl" lang="ar" {...register("detailAr")} />
          </Field>
        </div>
        {errors.root && (
          <p role="alert" className="text-sm text-danger">
            {errors.root.message}
          </p>
        )}
        <div className="mt-2 flex justify-end gap-2">
          <Button variant="secondary" onClick={close} disabled={mutation.isPending}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" loading={mutation.isPending}>
            {benefit ? t("common.saveChanges") : t("plans.benefit.add")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
