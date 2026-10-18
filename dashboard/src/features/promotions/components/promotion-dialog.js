"use client";

import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { ImagePicker } from "@/components/ui/image-picker";
import { Input, Select } from "@/components/ui/input";
import { savePicture } from "@/services/attachments.service";
import { useErrorMessage } from "@/hooks/use-error-message";
import { useCreatePromotion, usePromotionPartners, useUpdatePromotion } from "../hooks/use-promotions";

const EMPTY = { partnerId: "", titleEn: "", titleAr: "", linkUrl: "", startsOn: "", endsOn: "", isActive: true };
// The partner choice for a promotion that isn't for a partner
const OTHER = "other";

/**
 * Add (promotion = null) or edit a promotion: picture, an active partner (or "Other": not for a partner,
 * with a title in both languages and an optional link opened on tap), start and end dates.
 */
export function PromotionDialog({ open, promotion, onClose }) {
  const t = useTranslations();
  const errorMessage = useErrorMessage();
  const queryClient = useQueryClient();
  const create = useCreatePromotion();
  const update = useUpdatePromotion();
  const mutation = promotion ? update : create;
  const { data: partners } = usePromotionPartners(open);
  const [picture, setPicture] = useState({});
  const [pictureError, setPictureError] = useState(null);
  const [savingPicture, setSavingPicture] = useState(false);
  const [confirm, confirmDialog] = useConfirm();

  const schema = z
    .object({
      partnerId: z.string().min(1, t("promotions.fields.choosePartner")),
      titleEn: z.string().trim().max(80, t("validation.maxLength", { max: 80 })),
      titleAr: z.string().trim().max(80, t("validation.maxLength", { max: 80 })),
      linkUrl: z
        .string()
        .trim()
        .max(500, t("validation.maxLength", { max: 500 }))
        .refine((u) => u === "" || /^https:\/\/\S+\.\S+$/.test(u), t("promotions.fields.linkInvalid")),
      startsOn: z.string().min(1, t("validation.required")),
      endsOn: z.string().min(1, t("validation.required")),
      isActive: z.boolean(),
    })
    .refine((v) => !v.startsOn || !v.endsOn || v.endsOn >= v.startsOn, { path: ["endsOn"], message: t("promotions.fields.endBeforeStart") })
    .refine((v) => v.partnerId !== OTHER || v.titleEn, { path: ["titleEn"], message: t("validation.required") })
    .refine((v) => v.partnerId !== OTHER || v.titleAr, { path: ["titleAr"], message: t("validation.required") });

  const {
    register,
    handleSubmit,
    reset,
    watch,
    setError,
    formState: { errors },
  } = useForm({ resolver: zodResolver(schema), defaultValues: EMPTY });

  useEffect(() => {
    if (!open) return;
    setPicture({});
    setPictureError(null);
    reset(
      promotion
        ? {
            partnerId: promotion.partner?.id ?? OTHER,
            titleEn: promotion.titleEn ?? "",
            titleAr: promotion.titleAr ?? "",
            linkUrl: promotion.linkUrl ?? "",
            startsOn: promotion.startsOn,
            endsOn: promotion.endsOn,
            isActive: promotion.isActive,
          }
        : EMPTY,
    );
  }, [open, promotion, reset]);

  const close = () => {
    mutation.reset();
    onClose();
  };

  // The active partners; when editing, its partner stays in the list even if it's inactive now. Last: "Other".
  const options = [...(partners?.items ?? [])];
  if (promotion?.partner && !options.some((p) => p.id === promotion.partner.id)) {
    options.unshift({ id: promotion.partner.id, name: `${promotion.partner.name} (${t("promotions.partnerInactive")})` });
  }
  options.push({ id: OTHER, name: t("promotions.fields.otherOption") });
  const isOther = watch("partnerId") === OTHER;

  const onSubmit = (values) => {
    // A picture is required: a new one, or the one it has
    const hasPicture = picture.file || (promotion?.picture && !picture.remove);
    if (!hasPicture) return setPictureError(t("promotions.fields.pictureRequired"));
    const other = values.partnerId === OTHER;
    const payload = {
      partnerId: other ? null : values.partnerId,
      titleEn: other ? values.titleEn : null,
      titleAr: other ? values.titleAr : null,
      linkUrl: other ? values.linkUrl || null : null,
      startsOn: values.startsOn,
      endsOn: values.endsOn,
      isActive: values.isActive,
    };
    save(payload, values);
  };

  const save = (payload, values) =>
    mutation.mutate(promotion ? { id: promotion.id, ...payload } : payload, {
      onSuccess: async (saved) => {
        setSavingPicture(true);
        try {
          await savePicture({ ownerType: "promotion", ownerId: saved.id, purpose: "cover", current: promotion?.picture, choice: picture });
          await queryClient.invalidateQueries({ queryKey: ["promotions"] });
          toast.success(t(promotion ? "promotions.saved" : "promotions.added", { name: saved.name }));
          close();
        } catch (error) {
          setError("root", { message: t("pictures.saveFailed", { reason: errorMessage(error) }) });
        } finally {
          setSavingPicture(false);
        }
      },
      onError: async (error) => {
        // The partner already has a live or scheduled promotion: warn, and add only if confirmed
        if (error.code === "PROMOTION_PARTNER_HAS_ACTIVE") {
          const partner = options.find((o) => o.id === values.partnerId)?.name ?? "";
          const ok = await confirm({
            title: t("promotions.otherActive.title"),
            description: t("promotions.otherActive.body", { partner }),
            confirmLabel: t("promotions.otherActive.confirm"),
          });
          if (ok) save({ ...payload, confirmOtherActive: true }, values);
          return;
        }
        setError(
          error.code === "PROMOTION_DATES_INVALID" || error.code === "PROMOTION_ENDED" ? "endsOn" : ["PARTNER_INACTIVE", "PARTNER_NOT_FOUND"].includes(error.code) ? "partnerId" : "root",
          { message: errorMessage(error) },
        );
      },
    });

  return (
    <Dialog open={open} onClose={close} title={promotion ? t("promotions.editTitle", { name: promotion.name }) : t("promotions.addTitle")} closeLabel={t("common.close")} wide>
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <ImagePicker
            label={t("promotions.fields.picture")}
            hint={t("promotions.fields.pictureHint")}
            current={promotion?.picture}
            value={picture}
            onChange={(v) => {
              setPicture(v);
              setPictureError(null);
            }}
            aspect="aspect-[2/1]"
            width="w-80"
          />
          {pictureError && (
            <p role="alert" className="text-danger text-sm">
              {pictureError}
            </p>
          )}
        </div>

        <Field label={t("promotions.fields.partner")} htmlFor="promo-partner" hint={t("promotions.fields.partnerHint")} error={errors.partnerId?.message}>
          <Select id="promo-partner" aria-invalid={!!errors.partnerId} {...register("partnerId")}>
            <option value="">{t("promotions.fields.choosePartner")}</option>
            {options.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
        </Field>

        {isOther && (
          <div className="border-line bg-paper/40 flex flex-col gap-4 rounded-xl border p-4">
            <p className="text-muted text-[13px]">{t("promotions.fields.otherHint")}</p>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={t("promotions.fields.titleEn")} htmlFor="promo-title-en" error={errors.titleEn?.message}>
                <Input id="promo-title-en" dir="ltr" maxLength={80} placeholder="Ramadan Nights" aria-invalid={!!errors.titleEn} {...register("titleEn")} />
              </Field>
              <Field label={t("promotions.fields.titleAr")} htmlFor="promo-title-ar" error={errors.titleAr?.message}>
                <Input id="promo-title-ar" dir="rtl" lang="ar" maxLength={80} aria-invalid={!!errors.titleAr} {...register("titleAr")} />
              </Field>
            </div>
            <Field label={t("promotions.fields.link")} htmlFor="promo-link" hint={t("promotions.fields.linkHint")} error={errors.linkUrl?.message}>
              <Input id="promo-link" dir="ltr" type="url" placeholder="https://tamelite.com/events" aria-invalid={!!errors.linkUrl} {...register("linkUrl")} />
            </Field>
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("promotions.fields.startsOn")} htmlFor="promo-start" hint={t("promotions.fields.startsOnHint")} error={errors.startsOn?.message}>
            <Input id="promo-start" type="date" aria-invalid={!!errors.startsOn} {...register("startsOn")} />
          </Field>
          <Field label={t("promotions.fields.endsOn")} htmlFor="promo-end" hint={t("promotions.fields.endsOnHint")} error={errors.endsOn?.message}>
            <Input id="promo-end" type="date" aria-invalid={!!errors.endsOn} {...register("endsOn")} />
          </Field>
        </div>

        <label className="flex items-center gap-2.5 text-sm">
          <input type="checkbox" className="size-4 accent-[var(--color-brand)]" {...register("isActive")} />
          {t("promotions.fields.isActive")}
        </label>

        {errors.root && (
          <p role="alert" className="text-danger text-sm">
            {errors.root.message}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={close} disabled={mutation.isPending || savingPicture}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" loading={mutation.isPending || savingPicture}>
            {promotion ? t("common.save") : t("promotions.add")}
          </Button>
        </div>
      </form>
      {confirmDialog}
    </Dialog>
  );
}
