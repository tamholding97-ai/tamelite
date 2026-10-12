"use client";

import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useTranslations } from "next-intl";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { ImagePicker } from "@/components/ui/image-picker";
import { controlClass, Input, Select } from "@/components/ui/input";
import { useErrorMessage } from "@/hooks/use-error-message";
import { cn } from "@/lib/cn";
import { savePicture } from "@/services/attachments.service";
import { useCategories } from "@/features/categories/hooks/use-categories";
import { useCreatePartner, useUpdatePartner } from "../hooks/use-partners";
import { MenuPicker } from "./menu-picker";

const textarea = cn(controlClass, "h-auto min-h-16 py-2");
const EMPTY = { nameEn: "", nameAr: "", categoryId: "", phone: "", email: "", descriptionEn: "", descriptionAr: "", isActive: false };

/**
 * Add (partner = null) or edit a partner: names, phone, logo, cover picture and menu (optional). Its places are
 * branches (with map pins): `onAdded` opens them for a new partner.
 */
export function PartnerDialog({ open, partner, onClose, onAdded }) {
  const t = useTranslations();
  const errorMessage = useErrorMessage();
  const queryClient = useQueryClient();
  const create = useCreatePartner();
  const update = useUpdatePartner();
  const mutation = partner ? update : create;
  const [logo, setLogo] = useState({});
  const [cover, setCover] = useState({});
  const [menu, setMenu] = useState({});
  const [savingPictures, setSavingPictures] = useState(false);
  const { data: categories } = useCategories();
  // Main categories: the active ones, and the partner's current one
  const mainCategories = (categories?.items ?? []).filter((c) => c.depth === 0 && (c.isActive || c.id === partner?.category?.id));

  const schema = z.object({
    nameEn: z
      .string()
      .trim()
      .min(1, t("validation.required"))
      .max(120, t("validation.maxLength", { max: 120 })),
    nameAr: z
      .string()
      .trim()
      .min(1, t("validation.required"))
      .max(120, t("validation.maxLength", { max: 120 })),
    categoryId: z.string().min(1, t("partners.fields.categoryRequired")),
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
    descriptionEn: z.string().trim().max(2000, t("validation.maxLength", { max: 2000 })),
    descriptionAr: z.string().trim().max(2000, t("validation.maxLength", { max: 2000 })),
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
      partner
        ? {
            nameEn: partner.nameEn,
            nameAr: partner.nameAr,
            categoryId: partner.category?.id ?? "",
            phone: partner.phone ?? "",
            email: partner.email ?? "",
            descriptionEn: partner.descriptionEn ?? "",
            descriptionAr: partner.descriptionAr ?? "",
            isActive: partner.isActive,
          }
        : EMPTY,
    );
    setLogo({});
    setCover({});
    setMenu({});
  }, [open, partner, reset]);

  const close = () => {
    mutation.reset();
    onClose();
  };
  const onSubmit = (values) => {
    const payload = { ...values, phone: values.phone || null, email: values.email || null };
    mutation.mutate(partner ? { id: partner.id, ...payload } : payload, {
      onSuccess: async (saved) => {
        setSavingPictures(true);
        try {
          await savePicture({
            ownerType: "partner",
            ownerId: saved.id,
            purpose: "logo",
            current: partner?.logo,
            choice: logo,
          });
          await savePicture({
            ownerType: "partner",
            ownerId: saved.id,
            purpose: "cover",
            current: partner?.cover,
            choice: cover,
          });
          await savePicture({
            ownerType: "partner",
            ownerId: saved.id,
            purpose: "menu",
            current: partner?.menu,
            choice: menu,
          });
          toast.success(t(partner ? "partners.editDialog.saved" : "partners.add.saved", { name: saved.name }));
          close();
          if (!partner) onAdded?.(saved);
        } catch (error) {
          setError("root", { message: t("pictures.saveFailed", { reason: errorMessage(error) }) });
        } finally {
          setSavingPictures(false);
          queryClient.invalidateQueries({ queryKey: ["partners"] });
        }
      },
      onError: (error) => setError("root", { message: errorMessage(error) }),
    });
  };

  return (
    <Dialog
      open={open}
      onClose={close}
      title={partner ? t("partners.editDialog.title", { name: partner.name }) : t("partners.add.title")}
      description={partner ? undefined : t("partners.add.description")}
      closeLabel={t("common.close")}
      wide
    >
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="flex max-h-[70vh] flex-col gap-4 overflow-y-auto pe-1 relative">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("partners.fields.nameEn")} htmlFor="partner-name-en" error={errors.nameEn?.message}>
            <Input id="partner-name-en" dir="ltr" placeholder="Sushiminto" aria-invalid={!!errors.nameEn} {...register("nameEn")} />
          </Field>
          <Field label={t("partners.fields.nameAr")} htmlFor="partner-name-ar" error={errors.nameAr?.message}>
            <Input id="partner-name-ar" dir="rtl" lang="ar" aria-invalid={!!errors.nameAr} {...register("nameAr")} />
          </Field>
          <Field
            label={t("partners.fields.category")}
            htmlFor="partner-category"
            error={errors.categoryId?.message}
            hint={t("partners.fields.categoryHint")}
            className="sm:col-span-2"
          >
            <Select id="partner-category" aria-invalid={!!errors.categoryId} {...register("categoryId")}>
              <option value="">{t("partners.fields.chooseCategory")}</option>
              {mainCategories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("partners.fields.phone")} htmlFor="partner-phone" error={errors.phone?.message} hint={t("partners.fields.phoneHint")}>
            <Input id="partner-phone" dir="ltr" inputMode="tel" placeholder="+974 4444 0000" aria-invalid={!!errors.phone} {...register("phone")} />
          </Field>
          <Field label={t("partners.fields.email")} htmlFor="partner-email" error={errors.email?.message} hint={t("partners.fields.emailHint")}>
            <Input id="partner-email" type="email" dir="ltr" placeholder="hello@restaurant.qa" aria-invalid={!!errors.email} {...register("email")} />
          </Field>
          <Field label={t("partners.fields.descriptionEn")} htmlFor="partner-desc-en" error={errors.descriptionEn?.message} hint={t("partners.fields.descriptionHint")}>
            <textarea id="partner-desc-en" dir="ltr" rows={3} className={textarea} aria-invalid={!!errors.descriptionEn} {...register("descriptionEn")} />
          </Field>
          <Field label={t("partners.fields.descriptionAr")} htmlFor="partner-desc-ar" error={errors.descriptionAr?.message}>
            <textarea id="partner-desc-ar" dir="rtl" lang="ar" rows={3} className={textarea} aria-invalid={!!errors.descriptionAr} {...register("descriptionAr")} />
          </Field>
        </div>
        {!partner && <p className="text-muted text-[13px]">{t("partners.add.branchesNext")}</p>}
        <div className="grid gap-4 sm:grid-cols-2">
          <ImagePicker
            label={t("partners.fields.logo")}
            hint={t("partners.fields.logoHint")}
            current={partner?.logo}
            value={logo}
            onChange={setLogo}
            aspect="aspect-square"
            width="w-32"
          />
          <ImagePicker label={t("partners.fields.cover")} hint={t("partners.fields.coverHint")} current={partner?.cover} value={cover} onChange={setCover} />
        </div>
        <MenuPicker current={partner?.menu} value={menu} onChange={setMenu} />
        {partner ? (
          <label className="flex items-center gap-2.5 text-sm">
            <input type="checkbox" className="size-4 accent-[var(--color-brand)]" {...register("isActive")} disabled={!partner.isActive && partner.branchCount === 0} />
            {t("partners.fields.isActive")}
            {!partner.isActive && partner.branchCount === 0 && <span className="text-muted text-[13px]">({t("partners.setup.needsBranchShort")})</span>}
          </label>
        ) : (
          <p className="bg-brand-soft/30 text-ink rounded-lg px-3 py-2 text-[13px]">{t("partners.setup.newStartsInactive")}</p>
        )}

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
            {partner ? t("partners.editDialog.submit") : t("partners.add.submit")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
