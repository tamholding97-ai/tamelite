"use client";

import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useTranslations } from "next-intl";
import { Link, useRouter } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useErrorMessage } from "@/hooks/use-error-message";
import { useLogin } from "../hooks/use-login";

const USE_MOCKS = process.env.NEXT_PUBLIC_USE_MOCKS === "true";

function makeSchema(t) {
  return z.object({
    email: z.string().min(1, t("validation.required")).email(t("validation.email")),
    password: z.string().min(8, t("validation.passwordMin", { min: 8 })),
  });
}

export function LoginForm() {
  const t = useTranslations();
  const router = useRouter();
  const errorMessage = useErrorMessage();
  const login = useLogin();

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(makeSchema(t)),
    defaultValues: { email: "", password: "" },
  });

  const onSubmit = (values) =>
    login.mutate(values, {
      onSuccess: () => router.replace("/dashboard"),
      onError: (error) => {
        // Branch on the error code, never on the message
        if (error.code === "INVALID_CREDENTIALS") {
          setError("password", { message: errorMessage(error) });
        } else {
          setError("root", { message: errorMessage(error) });
        }
      },
    });

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="flex flex-col gap-4">
      <Field label={t("auth.email")} htmlFor="email" error={errors.email?.message}>
        <Input id="email" type="email" autoComplete="email" aria-invalid={!!errors.email} {...register("email")} />
      </Field>
      <Field label={t("auth.password")} htmlFor="password" error={errors.password?.message}>
        <Input
          id="password"
          type="password"
          autoComplete="current-password"
          aria-invalid={!!errors.password}
          {...register("password")}
        />
      </Field>
      <Link href="/forgot-password" className="-mt-2 self-end text-[13px] font-medium text-brand hover:underline">
        {t("auth.forgotLink")}
      </Link>

      {errors.root && (
        <p role="alert" className="rounded-[var(--radius-control)] bg-danger-soft px-3 py-2 text-sm text-danger">
          {errors.root.message}
        </p>
      )}

      <Button type="submit" loading={login.isPending} className="mt-2 w-full">
        {t("auth.signIn")}
      </Button>

      {USE_MOCKS && (
        <p className="text-[13px] text-muted">
          {t("auth.demoHint")} <span className="font-medium text-ink" dir="ltr">superadmin@tamelite.com / password123</span>
        </p>
      )}
    </form>
  );
}
