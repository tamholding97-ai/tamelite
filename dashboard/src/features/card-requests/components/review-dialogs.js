"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { AlertTriangle, Check, Copy, MailCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { useErrorMessage } from "@/hooks/use-error-message";
import { useReviewCardRequest } from "../hooks/use-card-requests";

/**
 * Confirms approving or rejecting. `review` is { request, decision } or null.
 * Calls onIssued({ name, email, password, emailDelivery }) when approval registered a new member.
 */
export function ReviewDialog({ review, onClose, onIssued }) {
  const t = useTranslations();
  const errorMessage = useErrorMessage();
  const mutation = useReviewCardRequest();
  if (!review) return null;

  const { request, decision } = review;
  const approving = decision === "approved";
  const vars = { name: request.name, type: request.cardTypeName };

  const close = () => {
    mutation.reset();
    onClose();
  };

  const confirm = () =>
    mutation.mutate(
      { id: request.id, status: decision },
      {
        onSuccess: (result) => {
          if (!approving) toast.success(t("cardRequests.review.rejected", vars));
          else if (result.temporaryPassword) {
            onIssued({
              name: result.member.name,
              email: result.member.email,
              password: result.temporaryPassword,
              emailDelivery: result.emailDelivery,
            });
          } else toast.success(t("cardRequests.review.upgraded", vars));
          close();
        },
        onError: (error) => toast.error(errorMessage(error)),
      },
    );

  return (
    <Dialog
      open
      onClose={close}
      title={t(approving ? "cardRequests.review.approveTitle" : "cardRequests.review.rejectTitle")}
      description={t(approving ? "cardRequests.review.approveBody" : "cardRequests.review.rejectBody", vars)}
      closeLabel={t("common.close")}
    >
      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={close} disabled={mutation.isPending}>
          {t("common.cancel")}
        </Button>
        <Button variant={approving ? "primary" : "danger"} onClick={confirm} loading={mutation.isPending}>
          {t(approving ? "cardRequests.approve" : "cardRequests.reject")}
        </Button>
      </div>
    </Dialog>
  );
}

/** Shows a new member's temporary password once. It isn't stored anywhere the dashboard can read again. */
export function TemporaryPasswordDialog({ issued, onClose }) {
  const t = useTranslations("cardRequests.tempPassword");
  const [copied, setCopied] = useState(false);
  if (!issued) return null;

  const copy = async () => {
    try {
      // Both, ready to paste into a message to the member
      await navigator.clipboard.writeText(`${t("email")}: ${issued.email}\n${t("password")}: ${issued.password}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error(t("copyFailed"));
    }
  };

  const done = () => {
    setCopied(false);
    onClose();
  };

  return (
    <Dialog
      open
      onClose={done}
      title={t(issued.resent ? "resentTitle" : "title")}
      description={t(issued.resent ? "resentDescription" : "description", { name: issued.name })}
      closeLabel={t("done")}
    >
      <p role="alert" className="mb-3 flex items-start gap-2 rounded-[var(--radius-control)] border border-[#efd08f] bg-warning-soft px-3 py-2 text-sm font-medium text-warning">
        <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
        {t("oneTimeWarning")}
      </p>
      <dl className="flex flex-col gap-3 rounded-[var(--radius-control)] border border-line bg-paper/60 p-4 text-sm">
        <div>
          <dt className="text-xs text-muted">{t("email")}</dt>
          <dd className="font-medium" dir="ltr">{issued.email}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted">{t("password")}</dt>
          <dd>
            <code className="select-all font-mono text-lg font-bold tracking-wider" dir="ltr">
              {issued.password}
            </code>
          </dd>
        </div>
      </dl>
      <Button variant="secondary" onClick={copy} className="mt-3 w-full" tooltip={t("copyTooltip")}>
        {copied ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />}
        {copied ? t("copied") : t("copy")}
      </Button>
      {issued.emailDelivery?.sent ? (
        <p className="mt-3 flex items-start gap-2 rounded-[var(--radius-control)] bg-success-soft px-3 py-2 text-sm text-success">
          <MailCheck className="mt-0.5 size-4 shrink-0" aria-hidden />
          {t("emailSent", { email: issued.email })}
        </p>
      ) : (
        <p role="alert" className="mt-3 flex items-start gap-2 rounded-[var(--radius-control)] bg-warning-soft px-3 py-2 text-sm text-warning">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
          {t({ failed: "emailFailed", no_email: "noEmail" }[issued.emailDelivery?.error] ?? "emailNotConfigured")}
        </p>
      )}
      <div className="mt-4 flex justify-end">
        <Button onClick={done}>{t("done")}</Button>
      </div>
    </Dialog>
  );
}
