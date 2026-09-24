"use client";

import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { useErrorMessage } from "@/hooks/use-error-message";
import { useDeleteCardRequest } from "../hooks/use-card-requests";

/** Confirms deleting a pending or rejected card request (super admin). `request` null = closed. */
export function DeleteCardRequestDialog({ request, onClose }) {
  const t = useTranslations();
  const errorMessage = useErrorMessage();
  const remove = useDeleteCardRequest();
  if (!request) return null;

  const close = () => {
    remove.reset();
    onClose();
  };

  const confirm = () =>
    remove.mutate(request.id, {
      onSuccess: () => {
        toast.success(t("cardRequests.delete.deleted", { name: request.name }));
        close();
      },
      onError: (error) => toast.error(errorMessage(error)),
    });

  return (
    <Dialog
      open
      onClose={close}
      title={t("cardRequests.delete.title")}
      description={t("cardRequests.delete.body", { name: request.name, email: request.email })}
      closeLabel={t("common.close")}
    >
      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={close} disabled={remove.isPending}>
          {t("common.cancel")}
        </Button>
        <Button variant="danger" onClick={confirm} loading={remove.isPending}>
          {t("cardRequests.delete.submit")}
        </Button>
      </div>
    </Dialog>
  );
}
