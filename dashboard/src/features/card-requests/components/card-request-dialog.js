"use client";

import { useEffect } from "react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useFormatter, useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { PhoneInput } from "@/components/ui/phone-input";
import { Field } from "@/components/ui/field";
import { Input, Select } from "@/components/ui/input";
import { useErrorMessage } from "@/hooks/use-error-message";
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
  MEMBERSHIP_PERIOD_REQUIRED: "membershipPeriod",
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
  const keepType =
    request && typesReady && !cardTypes.some((type) => type.key === request.cardType)
      ? request
      : null;
  const create = useCreateCardRequest();
  const update = useUpdateCardRequest();
  const mutation = request ? update : create;

  const schema = z
    .object({
      name: nameField(t),
      email: emailField(t),
      phone: phoneField(t, { optional: true }),
      cardType: z.string().min(1, t("validation.required")),
      membershipPeriod: z.string(),
    })
    .superRefine((values, ctx) => {
      // Paid card types need one of the periods they're offered for; free ones have none
      const type = cardTypes.find((c) => c.key === values.cardType);
      if (type && !type.isFree && !type.prices.some((p) => p.periodKey === values.membershipPeriod)) {
        ctx.addIssue({
          code: "custom",
          path: ["membershipPeriod"],
          message: t("validation.required"),
        });
      }
    });

  const {
    register,
    control,
    handleSubmit,
    reset,
    setError,
    formState: { errors },
    watch,
  } = useForm({ resolver: zodResolver(schema), defaultValues: EMPTY });
  const selectedType = cardTypes.find((c) => c.key === watch("cardType"));
  const isFree = Boolean(selectedType?.isFree);
  const offered = selectedType?.prices ?? [];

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

  const onSubmit = (values) => {
    const payload = { ...values, phone: values.phone.trim() || null, membershipPeriod: values.membershipPeriod || undefined };
    return mutation.mutate(request ? { id: request.id, ...payload } : payload, {
      onSuccess: (saved) => {
        toast.success(
          t(request ? "cardRequests.edit.saved" : "cardRequests.add.sent", { name: saved.name }),
        );
        close();
      },
      onError: (error) =>
        setError(FIELD_ERRORS[error.code] ?? "root", { message: errorMessage(error) }),
    });
  };

  const priceLabel = (type) =>
    type.isFree || type.prices.length === 0
      ? t("cardTypes.free")
      : t("cardTypes.fromPrice", { amount: format.number(type.fromPrice) });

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
          <Input
            id="cr-name"
            autoComplete="off"
            maxLength={NAME_MAX}
            aria-invalid={!!errors.name}
            {...register("name")}
          />
        </Field>
        <Field
          label={t("cardRequests.fields.email")}
          htmlFor="cr-email"
          error={errors.email?.message}
        >
          <Input
            id="cr-email"
            type="email"
            dir="ltr"
            autoComplete="off"
            aria-invalid={!!errors.email}
            {...register("email")}
          />
        </Field>
        <Field
          label={`${t("cardRequests.fields.phone")} (${t("cardRequests.fields.optional")})`}
          htmlFor="cr-phone"
          error={errors.phone?.message}
        >
          <Controller
            name="phone"
            control={control}
            render={({ field }) => (
              <PhoneInput
                id="cr-phone"
                value={field.value}
                onChange={field.onChange}
                onBlur={field.onBlur}
                invalid={!!errors.phone}
              />
            )}
          />
        </Field>
        <Field
          label={t("cardRequests.fields.cardType")}
          htmlFor="cr-type"
          error={errors.cardType?.message}
        >
          <Select id="cr-type" aria-invalid={!!errors.cardType} {...register("cardType")}>
            <option value="">{t("cardRequests.add.chooseType")}</option>
            {keepType && <option value={keepType.cardType}>{keepType.cardTypeName}</option>}
            {cardTypes.map((type) => (
              <option key={type.id} value={type.key}>
                {type.name} · {priceLabel(type)}
              </option>
            ))}
          </Select>
        </Field>
        {isFree ? (
          <p className="border-line bg-paper/60 text-muted rounded-[var(--radius-control)] border px-3 py-2 text-sm">
            {t("membership.freeNoPeriod")}
          </p>
        ) : (
          <Field
            label={t("membership.fields.period")}
            htmlFor="cr-period"
            error={errors.membershipPeriod?.message}
          >
            <Select
              id="cr-period"
              aria-invalid={!!errors.membershipPeriod}
              {...register("membershipPeriod")}
            >
              <option value="">{t("membership.choosePeriod")}</option>
              {offered.map((p) => (
                <option key={p.periodKey} value={p.periodKey}>
                  {p.periodName} · {t("cardTypes.qar", { amount: format.number(p.finalPrice) })}
                  {p.discountPercent > 0 ? ` (−${format.number(p.discountPercent)}%)` : ""}
                </option>
              ))}
            </Select>
          </Field>
        )}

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
            {request ? t("cardRequests.edit.submit") : t("cardRequests.add.submit")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
