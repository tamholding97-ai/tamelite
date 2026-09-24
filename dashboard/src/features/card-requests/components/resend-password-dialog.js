"use client";

import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { useErrorMessage } from "@/hooks/use-error-message";
import { useResendPassword } from "../hooks/use-card-requests";

/**
 * Super admin confirms issuing a new temporary password to the member an approved request
 * registered. Calls onIssued({ name, email, password, emailDelivery, resent: true }) on success.
 */
export function ResendPasswordDialog({ request, onClose, onIssued }) {
  const t = useTranslations();
  const errorMessage = useErrorMessage();
  const resend = useResendPassword();
  if (!request) return null;

  const close = () => {
    resend.reset();
    onClose();
  };

  const confirm = () =>
    resend.mutate(request.id, {
      onSuccess: (result) => {
        onIssued({
          name: result.member.name,
          email: result.member.email,
          password: result.temporaryPassword,
          emailDelivery: result.emailDelivery,
          resent: true,
        });
        close();
      },
      onError: (error) => toast.error(errorMessage(error)),
    });

  return (
    <Dialog
      open
      onClose={close}
      title={t("cardRequests.resend.title")}
      description={t("cardRequests.resend.body", { name: request.name, email: request.email })}
      closeLabel={t("common.close")}
    >
      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={close} disabled={resend.isPending}>
          {t("common.cancel")}
        </Button>
        <Button onClick={confirm} loading={resend.isPending}>
          {t("cardRequests.resend.submit")}
        </Button>
      </div>
    </Dialog>
  );
}
