"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

/**
 * For changes that mustn't happen by mistake (App versions, the Contact Support box, deleting a help
 * question): the admin's password, and optionally a value typed again (`typeValue`, e.g. a new minimum
 * version). The API checks the password; `error` shows what it answered.
 */
export function PasswordDialog({ open, title, description, typeValue, children, error, pending, confirmLabel, danger = false, onClose, onSubmit }) {
  const t = useTranslations("common.passwordConfirm");
  const tc = useTranslations("common");
  const [password, setPassword] = useState("");
  const [typed, setTyped] = useState("");
  useEffect(() => {
    if (open) {
      setPassword("");
      setTyped("");
    }
  }, [open]);
  const ready = password && (!typeValue || typed.trim() === typeValue);
  return (
    <Dialog open={open} onClose={onClose} title={title} description={description} closeLabel={tc("close")}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (ready && !pending) onSubmit(password);
        }}
        className="flex flex-col gap-4"
      >
        {children}
        {typeValue && (
          <Field label={t("type", { value: typeValue })} htmlFor="confirm-type">
            <Input id="confirm-type" dir="ltr" autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={typeValue} />
          </Field>
        )}
        <Field label={t("label")} htmlFor="confirm-password" hint={t("hint")} error={error}>
          <Input
            id="confirm-password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            aria-invalid={Boolean(error)}
          />
        </Field>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            {tc("cancel")}
          </Button>
          <Button type="submit" disabled={!ready} loading={pending} className={danger ? "bg-danger hover:bg-danger/90" : undefined}>
            {confirmLabel}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
