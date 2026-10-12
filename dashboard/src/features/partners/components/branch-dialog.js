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
import { Input, Select } from "@/components/ui/input";
import { useErrorMessage } from "@/hooks/use-error-message";
import { savePicture } from "@/services/attachments.service";
import { useCategories } from "@/features/categories/hooks/use-categories";
import { useLocationOptions } from "@/features/locations/hooks/use-locations";
import { useCreateBranch, useUpdateBranch } from "../hooks/use-partners";
import { checkHours, HoursField, PhonesField } from "./branch-contact-fields";
import { MapPicker } from "./map-picker";

const EMPTY = { nameEn: "", nameAr: "", addressEn: "", addressAr: "", email: "", isActive: true };
const PHONE = /^\+?[\d\s()-]{5,}$/;

/**
 * Add (branch = null) or edit a branch: name, address, logo (optional: the partner's otherwise), phone
 * numbers, email, opening hours (required) and its exact pin on the map.
 */
export function BranchDialog({ open, partner, branch, onClose }) {
  const t = useTranslations();
  const errorMessage = useErrorMessage();
  const queryClient = useQueryClient();
  const [logo, setLogo] = useState({});
  const [savingLogo, setSavingLogo] = useState(false);
  const create = useCreateBranch();
  const update = useUpdateBranch();
  const mutation = branch ? update : create;
  const [pin, setPin] = useState(null);
  const [pinError, setPinError] = useState(null);
  const [phones, setPhones] = useState([""]);
  const [phonesError, setPhonesError] = useState(null);
  const [hours, setHours] = useState(null);
  const [hoursError, setHoursError] = useState(null);
  // The branch's category: always the partner's (read-only here), or a sub-category of it
  const [categoryId, setCategoryId] = useState("");
  // The popular location it's in (optional): the active ones, and the branch's current one
  const [locationId, setLocationId] = useState("");
  const { data: locationList } = useLocationOptions(open);
  const locationOptions = [...(locationList?.items ?? [])];
  if (branch?.location && !locationOptions.some((l) => l.id === branch.location.id)) {
    locationOptions.unshift({ id: branch.location.id, name: `${branch.location.name} (${t("partners.branches.locationInactive")})` });
  }
  const { data: categories } = useCategories();
  const items = categories?.items ?? [];
  const byId = new Map(items.map((c) => [c.id, c]));
  const baseId = partner?.category?.id ?? "";
  const isUnder = (id) => {
    for (let at = byId.get(id); at?.parentId; at = byId.get(at.parentId)) if (at.parentId === baseId) return true;
    return false;
  };
  const subId = categoryId && categoryId !== baseId ? categoryId : "";
  // Everything under the partner's category, in tree order (active ones, and the branch's current one)
  const subOptions = items.filter((c) => isUnder(c.id) && (c.isActive || c.id === branch?.category?.id));

  const schema = z.object({
    nameEn: z.string().trim().min(1, t("validation.required")).max(120, t("validation.maxLength", { max: 120 })),
    nameAr: z.string().trim().min(1, t("validation.required")).max(120, t("validation.maxLength", { max: 120 })),
    addressEn: z.string().trim().max(300, t("validation.maxLength", { max: 300 })),
    addressAr: z.string().trim().max(300, t("validation.maxLength", { max: 300 })),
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
        ? { nameEn: branch.nameEn, nameAr: branch.nameAr, addressEn: branch.addressEn, addressAr: branch.addressAr, email: branch.email ?? "", isActive: branch.isActive }
        : EMPTY,
    );
    setPin(branch?.hasPin ? { latitude: branch.latitude, longitude: branch.longitude } : null);
    setPinError(null);
    setPhones(branch?.phones?.length ? branch.phones : [""]);
    setPhonesError(null);
    setHours(branch?.openingHours ?? null);
    setHoursError(null);
    setLogo({});
    setCategoryId(branch?.category?.id ?? partner?.category?.id ?? "");
    setLocationId(branch?.location?.id ?? "");
  }, [open, branch, partner, reset]);

  const close = () => {
    mutation.reset();
    onClose();
  };
  const onSubmit = (values) => {
    // The exact pin is the point of a branch
    if (!pin) return setPinError(t("partners.branches.pinRequired"));
    const numbers = phones.map((p) => p.trim()).filter(Boolean);
    if (numbers.some((p) => !PHONE.test(p) || p.length > 20)) return setPhonesError(t("validation.phone"));
    // Opening hours are required
    if (!hours) return setHoursError(t("partners.branches.hours.required"));
    const hoursProblem = checkHours(hours, t);
    if (hoursProblem) return setHoursError(hoursProblem);
    const payload = {
      ...values,
      phones: numbers,
      openingHours: hours,
      email: values.email || null,
      latitude: pin.latitude,
      longitude: pin.longitude,
      ...(categoryId ? { categoryId } : {}),
      locationId: locationId || null,
    };
    mutation.mutate(branch ? { partnerId: partner.id, id: branch.id, ...payload } : { partnerId: partner.id, ...payload }, {
      onSuccess: async (saved) => {
        setSavingLogo(true);
        try {
          await savePicture({ ownerType: "branch", ownerId: saved.id, purpose: "logo", current: branch?.logo, choice: logo });
          toast.success(t(branch ? "partners.branches.saved" : "partners.branches.added", { name: saved.name }));
          if (saved.partnerActivated) toast.success(t("partners.setup.activatedByBranch"));
          close();
        } catch (error) {
          setError("root", { message: t("pictures.saveFailed", { reason: errorMessage(error) }) });
        } finally {
          setSavingLogo(false);
          queryClient.invalidateQueries({ queryKey: ["partners"] });
        }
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
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="flex max-h-[76vh] flex-col gap-4 overflow-y-auto pe-1 relative">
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
          <Field label={t("partners.branches.category")} htmlFor="branch-category" hint={t("partners.branches.categoryHint")}>
            <Input id="branch-category" value={partner.category?.path.join(" › ") ?? "—"} readOnly aria-readonly className="bg-paper text-muted cursor-default" />
          </Field>
          {subOptions.length > 0 && (
            <Field label={t("partners.branches.subCategory")} htmlFor="branch-sub-category" hint={t("partners.branches.subCategoryHint")}>
              <Select id="branch-sub-category" value={subId} onChange={(e) => setCategoryId(e.target.value || baseId)}>
                <option value="">{t("partners.branches.noSubCategory")}</option>
                {subOptions.map((c) => (
                  <option key={c.id} value={c.id}>
                    {`${"\u2014 ".repeat(c.depth - 1)}${c.icon ? `${c.icon} ` : ""}${c.name}`}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          <Field label={t("partners.branches.location")} htmlFor="branch-location" hint={t("partners.branches.locationHint")}>
            <Select id="branch-location" value={locationId} onChange={(e) => setLocationId(e.target.value)}>
              <option value="">{t("partners.branches.noLocation")}</option>
              {locationOptions.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("partners.branches.email")} htmlFor="branch-email" error={errors.email?.message} hint={t("partners.branches.emailHint")}>
            <Input id="branch-email" type="email" dir="ltr" placeholder="pearl@restaurant.qa" aria-invalid={!!errors.email} {...register("email")} />
          </Field>
        </div>

        <ImagePicker
          label={t("partners.branches.logo")}
          hint={t("partners.branches.logoHint")}
          current={branch?.logo}
          value={logo}
          onChange={setLogo}
          aspect="aspect-square"
          width="w-32"
          fallback={partner.logo}
          fallbackLabel={t("partners.branches.partnerLogo")}
        />

        <PhonesField
          value={phones}
          onChange={(next) => {
            setPhones(next);
            setPhonesError(null);
          }}
          error={phonesError}
        />
        <HoursField
          required
          value={hours}
          onChange={(next) => {
            setHours(next);
            setHoursError(null);
          }}
          error={hoursError}
        />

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
          <Button type="submit" loading={mutation.isPending || savingLogo}>
            {branch ? t("partners.editDialog.submit") : t("partners.branches.add")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
