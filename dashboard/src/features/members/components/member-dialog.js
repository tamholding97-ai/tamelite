"use client";

import { useEffect } from "react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { PhoneInput } from "@/components/ui/phone-input";
import { Field } from "@/components/ui/field";
import { Input, Select } from "@/components/ui/input";
import { useErrorMessage } from "@/hooks/use-error-message";
import { emailField, NAME_MAX, nameField, phoneField } from "@/lib/validation";
import { useCardTypes } from "@/features/card-types/hooks/use-card-types";
import { useUpdateMember } from "../hooks/use-members";

// Errors the API ties to one field
const FIELD_ERRORS = {
  INVALID_EMAIL: "email",
  MEMBER_EMAIL_EXISTS: "email",
  EMAIL_OR_PHONE_REQUIRED: "email",
  MEMBER_PHONE_EXISTS: "phone",
  CARD_TYPE_NOT_FOUND: "cardType",
};

/** Super admin edits a member's details. Status changes use Suspend / Reactivate / Deactivate. */
export function MemberDialog({ member, onClose }) {
  const t = useTranslations();
  const errorMessage = useErrorMessage();
  const open = Boolean(member);
  const { data: cardTypes = [], isSuccess: typesReady } = useCardTypes({ enabled: open });
  const update = useUpdateMember();
  // A member can hold a type that has since been deactivated; keep it selectable
  const keepType =
    member?.cardType && typesReady && !cardTypes.some((type) => type.key === member.cardType) ? member : null;

  // App sign-ups may have only an email or only a mobile number; at least one is needed
  const schema = z
    .object({
      name: nameField(t),
      email: z.union([z.literal(""), emailField(t)]),
      phone: phoneField(t, { optional: true }),
      cardType: z.string(),
    })
    .refine((v) => v.email || v.phone, { path: ["email"], message: t("members.emailOrPhone") });

  const {
    register,
    control,
    handleSubmit,
    reset,
    setError,
    formState: { errors },
  } = useForm({ resolver: zodResolver(schema) });

  // Filled once the card types are there, so the select can show the saved type
  useEffect(() => {
    if (!member || !typesReady) return;
    reset({
      name: member.name,
      email: member.email ?? "",
      phone: member.phone ?? "",
      cardType: member.cardType ?? "",
    });
  }, [member, reset, typesReady]);

  const close = () => {
    update.reset();
    onClose();
  };

  const onSubmit = (values) =>
    update.mutate(
      { id: member.id, ...values },
      {
        onSuccess: (saved) => {
          toast.success(t("members.edit.saved", { name: saved.name }));
          close();
        },
        onError: (error) => setError(FIELD_ERRORS[error.code] ?? "root", { message: errorMessage(error) }),
      },
    );

  return (
    <Dialog
      open={open}
      onClose={close}
      title={t("members.edit.title")}
      description={t("members.edit.description")}
      closeLabel={t("common.close")}
    >
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="flex flex-col gap-4">
        <Field label={t("members.fields.name")} htmlFor="m-name" error={errors.name?.message}>
          <Input id="m-name" autoComplete="off" maxLength={NAME_MAX} aria-invalid={!!errors.name} {...register("name")} />
        </Field>
        <Field label={t("members.fields.email")} htmlFor="m-email" error={errors.email?.message}>
          <Input id="m-email" type="email" dir="ltr" autoComplete="off" aria-invalid={!!errors.email} {...register("email")} />
        </Field>
        <Field label={t("members.fields.phone")} htmlFor="m-phone" error={errors.phone?.message}>
          <Controller
            name="phone"
            control={control}
            render={({ field }) => (
              <PhoneInput
                id="m-phone"
                value={field.value}
                onChange={field.onChange}
                onBlur={field.onBlur}
                invalid={!!errors.phone}
              />
            )}
          />
        </Field>
        <Field label={t("members.fields.cardType")} htmlFor="m-type" error={errors.cardType?.message}>
          <Select id="m-type" aria-invalid={!!errors.cardType} {...register("cardType")}>
            <option value="">{t("members.noCard")}</option>
            {keepType && <option value={keepType.cardType}>{keepType.cardTypeName}</option>}
            {cardTypes.map((type) => (
              <option key={type.id} value={type.key}>
                {type.name}
              </option>
            ))}
          </Select>
        </Field>

        {errors.root && <p role="alert" className="text-sm text-danger">{errors.root.message}</p>}

        <div className="mt-2 flex justify-end gap-2">
          <Button variant="secondary" onClick={close}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" loading={update.isPending}>
            {t("members.edit.submit")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
