"use client";

import { useEffect } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useErrorMessage } from "@/hooks/use-error-message";
import { useCreatePeriod, useUpdatePeriod } from "../hooks/use-periods";

const EMPTY = { nameEn: "", nameAr: "", months: "", neverEnds: false, isActive: true };

/** Add (period = null) or edit a membership period. */
export function PeriodDialog({ open, period, onClose }) {
  const t = useTranslations();
  const errorMessage = useErrorMessage();
  const create = useCreatePeriod();
  const update = useUpdatePeriod();
  const [confirm, confirmDialog] = useConfirm();
  const mutation = period ? update : create;

  const schema = z
    .object({
      nameEn: z.string().trim().min(1, t("validation.required")).max(40, t("validation.maxLength", { max: 40 })),
      nameAr: z.string().trim().min(1, t("validation.required")).max(40, t("validation.maxLength", { max: 40 })),
      months: z.string(),
      neverEnds: z.boolean(),
      isActive: z.boolean(),
    })
    .superRefine((values, ctx) => {
      if (values.neverEnds) return;
      const months = Number(values.months);
      if (values.months.trim() === "" || !Number.isInteger(months) || months < 1 || months > 120) {
        ctx.addIssue({ code: "custom", path: ["months"], message: t("periods.fields.monthsInvalid") });
      }
    });

  const {
    register,
    handleSubmit,
    reset,
    setError,
    watch,
    formState: { errors },
  } = useForm({ resolver: zodResolver(schema), defaultValues: EMPTY });

  useEffect(() => {
    if (!open) return;
    reset(
      period
        ? {
            nameEn: period.nameEn,
            nameAr: period.nameAr,
            months: period.months === null ? "" : String(period.months),
            neverEnds: period.months === null,
            isActive: period.isActive,
          }
        : EMPTY,
    );
  }, [open, period, reset]);

  const close = () => {
    mutation.reset();
    onClose();
  };

  const onSubmit = async ({ neverEnds, months, ...values }) => {
    if (!(await confirm({ title: t(period ? "confirm.periodEdit.title" : "confirm.periodAdd.title", { name: values.nameEn }), description: t(period ? "confirm.periodEdit.description" : "confirm.periodAdd.description"), confirmLabel: t("common.saveChanges") }))) return;
    const payload = { ...values, months: neverEnds ? null : Number(months) };
    mutation.mutate(period ? { key: period.key, ...payload } : payload, {
      onSuccess: (saved) => {
        toast.success(t(period ? "periods.editDialog.saved" : "periods.add.saved", { name: saved.name }));
        close();
      },
      onError: (error) => setError(error.code === "PERIOD_ALREADY_EXISTS" ? "months" : "root", { message: errorMessage(error) }),
    });
  };

  const neverEnds = watch("neverEnds");

  return (
    <Dialog
      open={open}
      onClose={close}
      title={period ? t("periods.editDialog.title", { name: period.name }) : t("periods.add.title")}
      description={t("periods.add.description")}
      closeLabel={t("common.close")}
    >
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="flex flex-col gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("periods.fields.nameEn")} htmlFor="pd-name-en" error={errors.nameEn?.message}>
            <Input id="pd-name-en" dir="ltr" placeholder="6 months" aria-invalid={!!errors.nameEn} {...register("nameEn")} />
          </Field>
          <Field label={t("periods.fields.nameAr")} htmlFor="pd-name-ar" error={errors.nameAr?.message}>
            <Input id="pd-name-ar" dir="rtl" lang="ar" placeholder="6 أشهر" aria-invalid={!!errors.nameAr} {...register("nameAr")} />
          </Field>
        </div>
        <Field
          label={t("periods.fields.months")}
          htmlFor="pd-months"
          error={errors.months?.message}
          hint={period && period.memberCount > 0 ? t("periods.fields.monthsChangeHint") : t("periods.fields.monthsHint")}
        >
          <Input
            id="pd-months"
            type="number"
            min="1"
            max="120"
            step="1"
            inputMode="numeric"
            disabled={neverEnds}
            aria-invalid={!!errors.months}
            {...register("months")}
          />
        </Field>
        <label className="flex items-center gap-2.5 text-sm">
          <input type="checkbox" className="size-4 accent-[var(--color-brand)]" {...register("neverEnds")} />
          {t("periods.fields.neverEnds")}
        </label>
        <label className="flex items-center gap-2.5 text-sm">
          <input type="checkbox" className="size-4 accent-[var(--color-brand)]" {...register("isActive")} />
          {t("periods.fields.isActive")}
        </label>

        {errors.root && (
          <p role="alert" className="text-danger text-sm">
            {errors.root.message}
          </p>
        )}

        <div className="mt-2 flex justify-end gap-2">
          <Button variant="secondary" onClick={close}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" loading={mutation.isPending}>
            {period ? t("periods.editDialog.submit") : t("periods.add.submit")}
          </Button>
        </div>
      </form>
      {confirmDialog}
    </Dialog>
  );
}
