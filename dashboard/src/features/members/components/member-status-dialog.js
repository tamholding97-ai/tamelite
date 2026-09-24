"use client";

import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { useErrorMessage } from "@/hooks/use-error-message";
import { useChangeMemberStatus } from "../hooks/use-members";

// status -> message keys under members.statusDialog, and the confirm button style
const ACTIONS = {
  suspended: { key: "suspend", variant: "danger" },
  deactivated: { key: "deactivate", variant: "danger" },
  active: { key: "reactivate", variant: "primary" },
};

/**
 * Confirms suspending, reactivating or deactivating a member (super admin). Only the status
 * changes; nothing is removed. `change` is { member, status } or null.
 */
export function MemberStatusDialog({ change, onClose }) {
  const t = useTranslations();
  const errorMessage = useErrorMessage();
  const mutation = useChangeMemberStatus();
  if (!change) return null;

  const { member, status } = change;
  const action = ACTIONS[status];
  const vars = { name: member.name, email: member.email };

  const close = () => {
    mutation.reset();
    onClose();
  };

  const confirm = () =>
    mutation.mutate(
      { id: member.id, status },
      {
        onSuccess: () => {
          toast.success(t(`members.statusDialog.${action.key}.done`, vars));
          close();
        },
        onError: (error) => toast.error(errorMessage(error)),
      },
    );

  return (
    <Dialog
      open
      onClose={close}
      title={t(`members.statusDialog.${action.key}.title`, vars)}
      description={t(`members.statusDialog.${action.key}.body`, vars)}
      closeLabel={t("common.close")}
    >
      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={close} disabled={mutation.isPending}>
          {t("common.cancel")}
        </Button>
        <Button variant={action.variant} onClick={confirm} loading={mutation.isPending}>
          {t(`members.statusDialog.${action.key}.submit`)}
        </Button>
      </div>
    </Dialog>
  );
}
