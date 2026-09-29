"use client";

import { useEffect, useState } from "react";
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
import { useCreateBranch, useUpdateBranch } from "../hooks/use-partners";
import { MapPicker } from "./map-picker";

const EMPTY = { nameEn: "", nameAr: "", addressEn: "", addressAr: "", phone: "", email: "", isActive: true };

/** Add (branch = null) or edit a branch: its name, address, phone and exact pin on the map. */
export function BranchDialog({ open, partner, branch, onClose }) {
  const t = useTranslations();
  const errorMessage = useErrorMessage();
  const create = useCreateBranch();
  const update = useUpdateBranch();
  const mutation = branch ? update : create;
  const [pin, setPin] = useState(null);
  const [pinError, setPinError] = useState(null);

  const schema = z.object({
    nameEn: z.string().trim().min(1, t("validation.required")).max(120, t("validation.maxLength", { max: 120 })),
    nameAr: z.string().trim().min(1, t("validation.required")).max(120, t("validation.maxLength", { max: 120 })),
    addressEn: z.string().trim().max(300, t("validation.maxLength", { max: 300 })),
    addressAr: z.string().trim().max(300, t("validation.maxLength", { max: 300 })),
    phone: z
      .string()
      .trim()
      .max(20, t("validation.maxLength", { max: 20 }))
      .refine((v) => v === "" || /^\+?[\d\s()-]{5,}$/.test(v), t("validation.phone")),
    email: z
      .string()
      .trim()
      .max(254, t("validation.maxLength", { max: 254 }))
      .refine((v) => v === "" || z.string().email().safeParse(v).success, t("validation.email")),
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
      branch
        ? { nameEn: branch.nameEn, nameAr: branch.nameAr, addressEn: branch.addressEn, addressAr: branch.addressAr, phone: branch.phone ?? "", email: branch.email ?? "", isActive: branch.isActive }
        : EMPTY,
    );
    setPin(branch?.hasPin ? { latitude: branch.latitude, longitude: branch.longitude } : null);
    setPinError(null);
  }, [open, branch, reset]);

  const close = () => {
    mutation.reset();
    onClose();
  };
  const onSubmit = (values) => {
    // The exact pin is the point of a branch
    if (!pin) return setPinError(t("partners.branches.pinRequired"));
    const payload = { ...values, phone: values.phone || null, email: values.email || null, latitude: pin.latitude, longitude: pin.longitude };
    mutation.mutate(branch ? { partnerId: partner.id, id: branch.id, ...payload } : { partnerId: partner.id, ...payload }, {
      onSuccess: (saved) => {
        toast.success(t(branch ? "partners.branches.saved" : "partners.branches.added", { name: saved.name }));
        close();
      },
      onError: (error) => setError("root", { message: errorMessage(error) }),
    });
  };

  if (!open) return null;
  return (
    <Dialog
      open
      onClose={close}
      title={branch ? t("partners.branches.editTitle", { name: branch.name }) : t("partners.branches.addTitle", { partner: partner.name })}
      closeLabel={t("common.close")}
      wide
    >
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="flex max-h-[76vh] flex-col gap-4 overflow-y-auto pe-1">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("partners.branches.nameEn")} htmlFor="branch-name-en" error={errors.nameEn?.message}>
            <Input id="branch-name-en" dir="ltr" placeholder="Porto Arabia" aria-invalid={!!errors.nameEn} {...register("nameEn")} />
          </Field>
          <Field label={t("partners.branches.nameAr")} htmlFor="branch-name-ar" error={errors.nameAr?.message}>
            <Input id="branch-name-ar" dir="rtl" lang="ar" aria-invalid={!!errors.nameAr} {...register("nameAr")} />
          </Field>
          <Field label={t("partners.branches.addressEn")} htmlFor="branch-address-en" error={errors.addressEn?.message}>
            <Input id="branch-address-en" dir="ltr" placeholder="Tower 12, La Croisette, The Pearl" {...register("addressEn")} />
          </Field>
          <Field label={t("partners.branches.addressAr")} htmlFor="branch-address-ar" error={errors.addressAr?.message}>
            <Input id="branch-address-ar" dir="rtl" lang="ar" {...register("addressAr")} />
          </Field>
          <Field label={t("partners.branches.phone")} htmlFor="branch-phone" error={errors.phone?.message} hint={t("partners.branches.phoneHint")}>
            <Input id="branch-phone" dir="ltr" inputMode="tel" placeholder="+974 4444 0000" aria-invalid={!!errors.phone} {...register("phone")} />
          </Field>
          <Field label={t("partners.branches.email")} htmlFor="branch-email" error={errors.email?.message} hint={t("partners.branches.emailHint")}>
            <Input id="branch-email" type="email" dir="ltr" placeholder="pearl@restaurant.qa" aria-invalid={!!errors.email} {...register("email")} />
          </Field>
        </div>

        <fieldset className="flex flex-col gap-1.5">
          <legend className="text-ink mb-1 text-sm font-medium">{t("partners.branches.pin")}</legend>
          <MapPicker
            value={pin}
            onChange={(next) => {
              setPin(next);
              setPinError(null);
            }}
            idPrefix="branch-pin"
          />
          {pinError && (
            <p role="alert" className="text-danger text-[13px]">
              {pinError}
            </p>
          )}
        </fieldset>

        <label className="flex items-center gap-2.5 text-sm">
          <input type="checkbox" className="size-4 accent-[var(--color-brand)]" {...register("isActive")} />
          {t("partners.branches.isActive")}
        </label>

        {errors.root && (
          <p role="alert" className="text-danger text-sm">
            {errors.root.message}
          </p>
        )}
        <div className="bg-surface sticky bottom-0 z-10 mt-2 flex justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={close}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" loading={mutation.isPending}>
            {branch ? t("partners.editDialog.submit") : t("partners.branches.add")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
