"use client";

import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { ImagePicker } from "@/components/ui/image-picker";
import { Input, Select } from "@/components/ui/input";
import { savePicture } from "@/services/attachments.service";
import { useErrorMessage } from "@/hooks/use-error-message";
import { useCreatePromotion, usePromotionPartners, useUpdatePromotion } from "../hooks/use-promotions";

const EMPTY = { partnerId: "", startsOn: "", endsOn: "", isActive: true };

/** Add (promotion = null) or edit a partner promotion: picture, active partner, start and end dates. */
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

  const schema = z
    .object({
      partnerId: z.string().min(1, t("promotions.fields.choosePartner")),
      startsOn: z.string().min(1, t("validation.required")),
      endsOn: z.string().min(1, t("validation.required")),
      isActive: z.boolean(),
    })
    .refine((v) => !v.startsOn || !v.endsOn || v.endsOn >= v.startsOn, { path: ["endsOn"], message: t("promotions.fields.endBeforeStart") });

  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors },
  } = useForm({ resolver: zodResolver(schema), defaultValues: EMPTY });

  useEffect(() => {
    if (!open) return;
    setPicture({});
    setPictureError(null);
    reset(promotion ? { partnerId: promotion.partner.id, startsOn: promotion.startsOn, endsOn: promotion.endsOn, isActive: promotion.isActive } : EMPTY);
  }, [open, promotion, reset]);

  const close = () => {
    mutation.reset();
    onClose();
  };

  // The active partners; when editing, its partner stays in the list even if it's inactive now
  const options = [...(partners?.items ?? [])];
  if (promotion && !options.some((p) => p.id === promotion.partner.id)) {
    options.unshift({ id: promotion.partner.id, name: `${promotion.partner.name} (${t("promotions.partnerInactive")})` });
  }

  const onSubmit = (values) => {
    // A picture is required: a new one, or the one it has
    const hasPicture = picture.file || (promotion?.picture && !picture.remove);
    if (!hasPicture) return setPictureError(t("promotions.fields.pictureRequired"));
    mutation.mutate(promotion ? { id: promotion.id, ...values } : values, {
      onSuccess: async (saved) => {
        setSavingPicture(true);
        try {
          await savePicture({ ownerType: "promotion", ownerId: saved.id, purpose: "cover", current: promotion?.picture, choice: picture });
          await queryClient.invalidateQueries({ queryKey: ["promotions"] });
          toast.success(t(promotion ? "promotions.saved" : "promotions.added", { name: saved.partner.name }));
          close();
        } catch (error) {
          setError("root", { message: t("pictures.saveFailed", { reason: errorMessage(error) }) });
        } finally {
          setSavingPicture(false);
        }
      },
      onError: (error) =>
        setError(
          error.code === "PROMOTION_DATES_INVALID" || error.code === "PROMOTION_ENDED" ? "endsOn" : ["PARTNER_INACTIVE", "PARTNER_NOT_FOUND"].includes(error.code) ? "partnerId" : "root",
          { message: errorMessage(error) },
        ),
    });
  };

  return (
    <Dialog open={open} onClose={close} title={promotion ? t("promotions.editTitle", { name: promotion.partner.name }) : t("promotions.addTitle")} closeLabel={t("common.close")} wide>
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
    </Dialog>
  );
}
