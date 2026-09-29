"use client";

import { useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Wand2 } from "lucide-react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { SvgIcon } from "@/components/ui/category-icon";
import { Field } from "@/components/ui/field";
import { ImagePicker } from "@/components/ui/image-picker";
import { controlClass, Input, Select } from "@/components/ui/input";
import { useErrorMessage } from "@/hooks/use-error-message";
import { cn } from "@/lib/cn";
import { EmojiPicker } from "@/features/card-types/components/emoji-picker";
import { savePicture } from "@/services/attachments.service";
import { useCategoryIcons, useCreateCategory, useUpdateCategory } from "../hooks/use-categories";

const CATEGORY_ICONS = ["🍽️", "☕", "🛍️", "💆", "🏋️", "🎬", "🏨", "✈️", "🚗", "💄", "🎁", "🏥", "🎓", "⚽", "🐾", "💎"];
const EMPTY = {
  parentId: "",
  nameEn: "",
  nameAr: "",
  descriptionEn: "",
  descriptionAr: "",
  icon: "",
  isActive: true,
  restricted: false,
  cardTypes: [],
  allowsChildren: false,
  iconKey: "auto",
};

/**
 * A main category's icon: "Automatic" (chosen from the name when saved, and again when the name
 * changes) or one picked from the set.
 */
function IconChoice({ value, onChange, category, icons, label }) {
  const t = useTranslations("categories.fields");
  const options = [{ key: "auto", label: t("iconAuto") }, ...(icons ?? [])];
  return (
    <div role="radiogroup" aria-label={label} className="grid grid-cols-[repeat(auto-fill,minmax(4.5rem,1fr))] gap-2">
      {options.map((icon) => {
        const on = value === icon.key;
        return (
          <button
            key={icon.key}
            type="button"
            role="radio"
            aria-checked={on}
            title={icon.label}
            onClick={() => onChange(icon.key)}
            className={cn(
              "flex cursor-pointer flex-col items-center gap-1 rounded-lg border px-1 py-2 text-center text-[11px] leading-tight",
              on ? "border-brand bg-brand-soft/50 text-ink" : "border-line text-muted hover:bg-paper",
            )}
          >
            {icon.key === "auto" ? (
              category?.iconAuto && category.iconSvg ? (
                <SvgIcon svg={category.iconSvg} className="text-brand size-6" />
              ) : (
                <Wand2 className="text-brand size-6" aria-hidden />
              )
            ) : (
              <SvgIcon svg={icon.svg} className="text-brand size-6" />
            )}
            <span className="line-clamp-2">{icon.label}</span>
          </button>
        );
      })}
    </div>
  );
}

/** Whether `item` sits somewhere under the category `rootId`. */
function isUnder(item, rootId, items) {
  for (let at = item; at?.parentId; at = items.find((i) => i.id === at.parentId)) {
    if (at.parentId === rootId) return true;
  }
  return false;
}

/** Everything under `id` (to keep a category from moving below itself). */
function descendantsOf(id, items) {
  const out = new Set([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const item of items) {
      if (item.parentId && out.has(item.parentId) && !out.has(item.id)) {
        out.add(item.id);
        grew = true;
      }
    }
  }
  return out;
}

/**
 * Add (category = null, optional `parentId`) or edit a category: names, icon, and which plans can
 * open it — the parent's, or fewer. `mode` "main": a top-level category (no parent). `mode` "sub":
 * a sub-category, placed under a main category or under a sub-category that has sub-categories,
 * with the option to have its own sub-categories.
 */
export function CategoryDialog({ open, mode = "sub", category, parentId, data, onClose }) {
  const t = useTranslations();
  const errorMessage = useErrorMessage();
  const queryClient = useQueryClient();
  const { data: iconSet } = useCategoryIcons();
  const [cover, setCover] = useState({});
  const [savingPicture, setSavingPicture] = useState(false);
  const create = useCreateCategory();
  const update = useUpdateCategory();
  const mutation = category ? update : create;
  const items = useMemo(() => data?.items ?? [], [data]);
  const allPlans = data?.plans ?? [];

  const schema = z
    .object({
      parentId: z.string(),
      nameEn: z.string().trim().min(1, t("validation.required")).max(80, t("validation.maxLength", { max: 80 })),
      nameAr: z.string().trim().min(1, t("validation.required")).max(80, t("validation.maxLength", { max: 80 })),
      descriptionEn: z.string().trim().max(500, t("validation.maxLength", { max: 500 })),
      descriptionAr: z.string().trim().max(500, t("validation.maxLength", { max: 500 })),
      icon: z.string().max(16),
      isActive: z.boolean(),
      restricted: z.boolean(),
      cardTypes: z.array(z.string()),
      allowsChildren: z.boolean(),
      iconKey: z.string(),
    })
    .superRefine((v, ctx) => {
      if (mode === "sub" && !v.parentId) ctx.addIssue({ code: "custom", path: ["parentId"], message: t("categories.fields.parentRequired") });
      if (v.restricted && v.cardTypes.length === 0) ctx.addIssue({ code: "custom", path: ["cardTypes"], message: t("categories.fields.plansRequired") });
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

  useEffect(() => {
    if (!open) return;
    reset(
      category
        ? {
            parentId: category.parentId ?? "",
            nameEn: category.nameEn,
            nameAr: category.nameAr,
            descriptionEn: category.descriptionEn,
            descriptionAr: category.descriptionAr,
            icon: category.icon,
            isActive: category.isActive,
            restricted: category.restricted,
            cardTypes: category.cardTypes,
            allowsChildren: category.allowsChildren,
            iconKey: category.iconAuto || !category.iconKey ? "auto" : category.iconKey,
          }
        : { ...EMPTY, parentId: parentId ?? "" },
    );
    setCover({});
  }, [open, category, parentId, reset]);

  const chosenParent = watch("parentId");
  const restricted = watch("restricted");
  const cardTypes = watch("cardTypes");
  const parent = items.find((i) => i.id === chosenParent);
  // A child can only be open to its parent's plans
  const parentPlans = parent ? parent.plans : allPlans;
  const blocked = category ? descendantsOf(category.id, items) : new Set();

  // Plans the new parent doesn't have are dropped from the list
  useEffect(() => {
    const keys = parentPlans.map((p) => p.key);
    const kept = (cardTypes ?? []).filter((k) => keys.includes(k));
    if (kept.length !== (cardTypes ?? []).length) setValue("cardTypes", kept);
  }, [chosenParent]); // eslint-disable-line react-hooks/exhaustive-deps -- only when the parent changes

  const close = () => {
    mutation.reset();
    onClose();
  };
  const onSubmit = ({ parentId: pid, iconKey, ...values }) => {
    const payload = {
      ...values,
      parentId: mode === "main" ? null : pid || null,
      cardTypes: values.restricted ? values.cardTypes : [],
      allowsChildren: mode === "main" ? true : values.allowsChildren,
      // Main categories: the picked icon, or null = automatic from the name
      ...(mode === "main" ? { iconKey: iconKey === "auto" ? null : iconKey } : {}),
    };
    mutation.mutate(category ? { id: category.id, ...payload } : payload, {
      onSuccess: async (saved) => {
        // Then the picture: saved separately, so the category is kept even if the upload fails
        setSavingPicture(true);
        try {
          await savePicture({ ownerType: "category", ownerId: saved.id, purpose: "cover", current: category?.cover, choice: cover });
          toast.success(t(category ? "categories.editDialog.saved" : "categories.add.saved", { name: saved.name }));
          close();
        } catch (error) {
          setCover({});
          setError("root", { message: t("pictures.saveFailed", { reason: errorMessage(error) }) });
        } finally {
          setSavingPicture(false);
          queryClient.invalidateQueries({ queryKey: ["categories"] });
        }
      },
      onError: (error) => setError("root", { message: errorMessage(error) }),
    });
  };

  const textarea = cn(controlClass, "h-auto min-h-16 py-2");
  const planNames = (list) => list.map((p) => p.name).join(", ");

  return (
    <Dialog
      open={open}
      onClose={close}
      title={
        category
          ? t("categories.editDialog.title", { name: category.name })
          : t(mode === "main" ? "categories.add.title" : "categories.addSub.title")
      }
      closeLabel={t("common.close")}
      wide
    >
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="flex max-h-[70vh] flex-col gap-4 overflow-y-auto pe-1">
        {mode === "sub" && (
          <Field label={t("categories.fields.parent")} htmlFor="cat-parent" error={errors.parentId?.message} hint={t("categories.fields.parentSubHint")}>
            <Select id="cat-parent" aria-invalid={!!errors.parentId} {...register("parentId")}>
              <option value="">{t("categories.fields.chooseParent")}</option>
              {items
                .filter((main) => main.depth === 0 && (main.isActive || main.id === category?.parentId))
                .map((main) => (
                  <optgroup key={main.id} label={`${main.icon ? `${main.icon} ` : ""}${main.name}`}>
                    <option value={main.id}>{t("categories.fields.directlyUnder", { name: main.name })}</option>
                    {items
                      .filter((i) => isUnder(i, main.id, items))
                      .filter((i) => i.allowsChildren && (i.isActive || i.id === category?.parentId) && !blocked.has(i.id))
                      .map((i) => (
                        <option key={i.id} value={i.id}>
                          {`${"\u2014 ".repeat(i.depth)}${i.icon ? `${i.icon} ` : ""}${i.name}`}
                        </option>
                      ))}
                  </optgroup>
                ))}
            </Select>
          </Field>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("categories.fields.nameEn")} htmlFor="cat-name-en" error={errors.nameEn?.message}>
            <Input id="cat-name-en" dir="ltr" placeholder="Restaurants" aria-invalid={!!errors.nameEn} {...register("nameEn")} />
          </Field>
          <Field label={t("categories.fields.nameAr")} htmlFor="cat-name-ar" error={errors.nameAr?.message}>
            <Input id="cat-name-ar" dir="rtl" lang="ar" aria-invalid={!!errors.nameAr} {...register("nameAr")} />
          </Field>
          <Field label={t("categories.fields.descriptionEn")} htmlFor="cat-desc-en" error={errors.descriptionEn?.message}>
            <textarea id="cat-desc-en" dir="ltr" rows={2} className={textarea} {...register("descriptionEn")} />
          </Field>
          <Field label={t("categories.fields.descriptionAr")} htmlFor="cat-desc-ar" error={errors.descriptionAr?.message}>
            <textarea id="cat-desc-ar" dir="rtl" lang="ar" rows={2} className={textarea} {...register("descriptionAr")} />
          </Field>
        </div>
        {mode === "main" ? (
          <div className="flex flex-col gap-1.5">
            <span className="text-ink text-sm font-medium">{t("categories.fields.appIcon")}</span>
            <Controller
              name="iconKey"
              control={control}
              render={({ field }) => (
                <IconChoice value={field.value} onChange={field.onChange} category={category} icons={iconSet?.icons} label={t("categories.fields.appIcon")} />
              )}
            />
            <p className="text-muted text-[13px]">{t("categories.fields.appIconHint")}</p>
          </div>
        ) : (
          <Field label={t("categories.fields.icon")} htmlFor="cat-icon">
            <Controller
              name="icon"
              control={control}
              render={({ field }) => (
                <EmojiPicker id="cat-icon" value={field.value} onChange={field.onChange} options={CATEGORY_ICONS} label={t("categories.fields.icon")} />
              )}
            />
          </Field>
        )}
        <ImagePicker label={t("categories.fields.picture")} hint={t("categories.fields.pictureHint")} current={category?.cover} value={cover} onChange={setCover} />

        <fieldset className="flex flex-col gap-2">
          <legend className="text-ink mb-1 text-sm font-medium">{t("categories.fields.access")}</legend>
          <label className="flex items-start gap-2.5 text-sm">
            <input type="radio" className="mt-0.5 size-4 accent-[var(--color-brand)]" checked={!restricted} onChange={() => setValue("restricted", false)} />
            <span>
              {parent ? t("categories.fields.sameAsParent") : t("categories.fields.allPlans")}
              <span className="text-muted block text-[13px]">{planNames(parentPlans)}</span>
            </span>
          </label>
          <label className="flex items-start gap-2.5 text-sm">
            <input type="radio" className="mt-0.5 size-4 accent-[var(--color-brand)]" checked={restricted} onChange={() => setValue("restricted", true)} />
            <span>{t("categories.fields.onlySome")}</span>
          </label>
          {restricted && (
            <div className="ms-7 flex flex-wrap gap-2" role="group" aria-label={t("categories.fields.access")}>
              {parentPlans.map((plan) => {
                const on = cardTypes.includes(plan.key);
                return (
                  <label
                    key={plan.key}
                    className={cn(
                      "flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 text-sm",
                      on ? "border-brand bg-brand-soft/50" : "border-line",
                    )}
                  >
                    <input
                      type="checkbox"
                      className="size-4 accent-[var(--color-brand)]"
                      checked={on}
                      onChange={() => setValue("cardTypes", on ? cardTypes.filter((k) => k !== plan.key) : [...cardTypes, plan.key], { shouldValidate: true })}
                    />
                    {plan.name}
                  </label>
                );
              })}
            </div>
          )}
          {errors.cardTypes && <p role="alert" className="text-danger ms-7 text-[13px]">{errors.cardTypes.message}</p>}
          <p className="text-muted text-[13px]">{t("categories.fields.accessHint")}</p>
        </fieldset>

        {mode === "sub" && (
          <label className="flex items-start gap-2.5 text-sm">
            <input type="checkbox" className="mt-0.5 size-4 accent-[var(--color-brand)]" {...register("allowsChildren")} />
            <span>
              {t("categories.fields.allowsChildren")}
              <span className="text-muted block text-[13px]">{t("categories.fields.allowsChildrenHint")}</span>
            </span>
          </label>
        )}
        <label className="flex items-center gap-2.5 text-sm">
          <input type="checkbox" className="size-4 accent-[var(--color-brand)]" {...register("isActive")} />
          {t("categories.fields.isActive")}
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
          <Button type="submit" loading={mutation.isPending || savingPicture}>
            {category ? t("categories.editDialog.submit") : t(mode === "main" ? "categories.add.submit" : "categories.addSub.submit")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
