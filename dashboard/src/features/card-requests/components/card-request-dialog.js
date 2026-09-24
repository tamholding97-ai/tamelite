"use client";

import { useEffect } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useFormatter, useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input, Select } from "@/components/ui/input";
import { useErrorMessage } from "@/hooks/use-error-message";
import { MEMBERSHIP_PERIODS } from "@/lib/membership";
import { emailField, NAME_MAX, nameField, phoneField } from "@/lib/validation";
import { useCardTypes } from "@/features/card-types/hooks/use-card-types";
import { useCreateCardRequest, useUpdateCardRequest } from "../hooks/use-card-requests";

// Errors the API ties to one field
const FIELD_ERRORS = {
  INVALID_EMAIL: "email",
  MEMBER_EMAIL_EXISTS: "email",
  CARD_REQUEST_ALREADY_PENDING: "email",
  MEMBER_PHONE_EXISTS: "phone",
  CARD_REQUEST_PHONE_PENDING: "phone",
  CARD_TYPE_NOT_FOUND: "cardType",
  CARD_REQUEST_PERIOD_MISSING: "membershipPeriod",
};

const EMPTY = { name: "", email: "", phone: "", cardType: "", membershipPeriod: "" };

/**
 * Add a member/subscriber without payment (a super admin approves it later), or, with `request`,
 * edit a pending request (super admin).
 */
export function CardRequestDialog({ open, onClose, request = null }) {
  const t = useTranslations();
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  const { data: cardTypes = [], isSuccess: typesReady } = useCardTypes({ enabled: open });
  // A request can still hold a type that has since been deactivated; keep it selectable while editing
  const keepType = request && typesReady && !cardTypes.some((type) => type.key === request.cardType) ? request : null;
  const create = useCreateCardRequest();
  const update = useUpdateCardRequest();
  const mutation = request ? update : create;

  const schema = z.object({
    name: nameField(t),
    email: emailField(t),
    phone: phoneField(t),
    cardType: z.string().min(1, t("validation.required")),
    membershipPeriod: z.string().min(1, t("validation.required")),
  });

  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors },
  } = useForm({ resolver: zodResolver(schema), defaultValues: EMPTY });

  // Filled once the card types are there, so the select can show the saved type
  useEffect(() => {
    if (!open || !typesReady) return;
    reset(
      request
        ? {
            name: request.name,
            email: request.email,
            phone: request.phone ?? "",
            cardType: request.cardType,
            membershipPeriod: request.membershipPeriod ?? "",
          }
        : EMPTY,
    );
  }, [open, request, reset, typesReady]);

  const close = () => {
    reset(EMPTY);
    mutation.reset();
    onClose();
  };

  const onSubmit = (values) =>
    mutation.mutate(request ? { id: request.id, ...values } : values, {
      onSuccess: (saved) => {
        toast.success(t(request ? "cardRequests.edit.saved" : "cardRequests.add.sent", { name: saved.name }));
        close();
      },
      onError: (error) => setError(FIELD_ERRORS[error.code] ?? "root", { message: errorMessage(error) }),
    });

  const priceLabel = (price) =>
    price > 0 ? t("cardTypes.perMonth", { amount: format.number(price) }) : t("cardTypes.free");

  return (
    <Dialog
      open={open}
      onClose={close}
      title={request ? t("cardRequests.edit.title") : t("cardRequests.add.title")}
      description={request ? t("cardRequests.edit.description") : t("cardRequests.add.description")}
      closeLabel={t("common.close")}
    >
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="flex flex-col gap-4">
        <Field label={t("cardRequests.fields.name")} htmlFor="cr-name" error={errors.name?.message}>
          <Input id="cr-name" autoComplete="off" maxLength={NAME_MAX} aria-invalid={!!errors.name} {...register("name")} />
        </Field>
        <Field label={t("cardRequests.fields.email")} htmlFor="cr-email" error={errors.email?.message}>
          <Input id="cr-email" type="email" dir="ltr" autoComplete="off" aria-invalid={!!errors.email} {...register("email")} />
        </Field>
        <Field label={t("cardRequests.fields.phone")} htmlFor="cr-phone" error={errors.phone?.message}>
          <Input
            id="cr-phone"
            type="tel"
            dir="ltr"
            inputMode="tel"
            placeholder="+974 5555 1234"
            autoComplete="off"
            aria-invalid={!!errors.phone}
            {...register("phone")}
          />
        </Field>
        <Field label={t("cardRequests.fields.cardType")} htmlFor="cr-type" error={errors.cardType?.message}>
          <Select id="cr-type" aria-invalid={!!errors.cardType} {...register("cardType")}>
            <option value="">{t("cardRequests.add.chooseType")}</option>
            {keepType && <option value={keepType.cardType}>{keepType.cardTypeName}</option>}
            {cardTypes.map((type) => (
              <option key={type.id} value={type.key}>
                {type.name} · {priceLabel(type.price)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t("membership.fields.period")} htmlFor="cr-period" error={errors.membershipPeriod?.message}>
          <Select id="cr-period" aria-invalid={!!errors.membershipPeriod} {...register("membershipPeriod")}>
            <option value="">{t("membership.choosePeriod")}</option>
            {MEMBERSHIP_PERIODS.map((p) => (
              <option key={p} value={p}>
                {t(`membership.periods.${p}`)}
              </option>
            ))}
          </Select>
        </Field>

        {errors.root && <p role="alert" className="text-sm text-danger">{errors.root.message}</p>}

        <div className="mt-2 flex justify-end gap-2">
          <Button variant="secondary" onClick={close}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" loading={mutation.isPending}>
            {request ? t("cardRequests.edit.submit") : t("cardRequests.add.submit")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
