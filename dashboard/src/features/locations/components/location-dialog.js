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
import { Input } from "@/components/ui/input";
import { savePicture } from "@/services/attachments.service";
import { useErrorMessage } from "@/hooks/use-error-message";
import { useCreateLocation, useUpdateLocation } from "../hooks/use-locations";

const EMPTY = { nameEn: "", nameAr: "", isActive: true };

/** Add (location = null) or edit a popular location: names, picture (optional), active. */
export function LocationDialog({ open, location, onClose }) {
  const t = useTranslations();
  const errorMessage = useErrorMessage();
  const queryClient = useQueryClient();
  const create = useCreateLocation();
  const update = useUpdateLocation();
  const mutation = location ? update : create;
  const [picture, setPicture] = useState({});
  const [savingPicture, setSavingPicture] = useState(false);

  const schema = z.object({
    nameEn: z.string().trim().min(1, t("validation.required")).max(120),
    nameAr: z.string().trim().min(1, t("validation.required")).max(120),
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
    setPicture({});
    reset(location ? { nameEn: location.nameEn, nameAr: location.nameAr, isActive: location.isActive } : EMPTY);
  }, [open, location, reset]);

  const close = () => {
    mutation.reset();
    onClose();
  };

  const onSubmit = (values) =>
    mutation.mutate(location ? { id: location.id, ...values } : values, {
      onSuccess: async (saved) => {
        setSavingPicture(true);
        try {
          await savePicture({ ownerType: "location", ownerId: saved.id, purpose: "cover", current: location?.picture, choice: picture });
          await queryClient.invalidateQueries({ queryKey: ["locations"] });
          toast.success(t(location ? "locations.saved" : "locations.added", { name: saved.name }));
          close();
        } catch (error) {
          setError("root", { message: t("pictures.saveFailed", { reason: errorMessage(error) }) });
        } finally {
          setSavingPicture(false);
        }
      },
      onError: (error) => setError(error.code === "LOCATION_ALREADY_EXISTS" ? "nameEn" : "root", { message: errorMessage(error) }),
    });

  return (
    <Dialog open={open} onClose={close} title={location ? t("locations.editTitle", { name: location.name }) : t("locations.addTitle")} closeLabel={t("common.close")}>
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="flex flex-col gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("locations.fields.nameEn")} htmlFor="loc-name-en" error={errors.nameEn?.message}>
            <Input id="loc-name-en" dir="ltr" placeholder="Place Vendome" aria-invalid={!!errors.nameEn} {...register("nameEn")} />
          </Field>
          <Field label={t("locations.fields.nameAr")} htmlFor="loc-name-ar" error={errors.nameAr?.message}>
            <Input id="loc-name-ar" dir="rtl" lang="ar" aria-invalid={!!errors.nameAr} {...register("nameAr")} />
          </Field>
        </div>
        <ImagePicker label={t("locations.fields.picture")} hint={t("locations.fields.pictureHint")} current={location?.picture} value={picture} onChange={setPicture} />
        <label className="flex items-center gap-2.5 text-sm">
          <input type="checkbox" className="size-4 accent-[var(--color-brand)]" {...register("isActive")} />
          {t("locations.fields.isActive")}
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
            {location ? t("common.save") : t("locations.add")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
