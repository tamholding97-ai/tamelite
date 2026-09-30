"use client";

import { useTranslations } from "next-intl";
import { AlertTriangle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Link } from "@/i18n/navigation";
import { useErrorMessage } from "@/hooks/use-error-message";
import { useDeactivateCategory } from "../hooks/use-categories";
import { descendants } from "./category-cells";

/**
 * Make a category inactive (never deleted; its sub-categories are hidden with it). Not possible while
 * active partners use it or one of its sub-categories: the dialog says so and links to them.
 */
export function DeactivateCategoryDialog({ category, items, onClose, onDone }) {
  const t = useTranslations();
  const errorMessage = useErrorMessage();
  const deactivate = useDeactivateCategory();
  if (!category) return null;
  const inUse = category.activePartners > 0;
  const run = () =>
    deactivate.mutate(category.id, {
      onSuccess: () => {
        toast.success(t("categories.deactivateDialog.done", { name: category.name }));
        onClose();
        onDone?.();
      },
      onError: (err) => toast.error(errorMessage(err)),
    });

  return (
    <Dialog
      open
      onClose={onClose}
      title={t("categories.deactivateDialog.title", { name: category.name })}
      description={inUse ? undefined : t("categories.deactivateDialog.body", { count: descendants(category.id, items).filter((d) => d.isActive).length })}
      closeLabel={t("common.close")}
    >
      {inUse && (
        <div role="alert" className="border-warning/30 bg-warning-soft text-ink mb-4 flex gap-3 rounded-lg border p-3 text-sm">
          <AlertTriangle className="text-warning mt-0.5 size-4 shrink-0" aria-hidden />
          <div>
            <p className="font-medium">{t("categories.inUse.title", { count: category.activePartners })}</p>
            <p className="text-muted mt-0.5">{t("categories.inUse.body")}</p>
            <Link href={`/partners?category=${category.id}`} className="text-brand mt-1.5 inline-block font-medium hover:underline">
              {t("categories.inUse.link")}
            </Link>
          </div>
        </div>
      )}
      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={onClose} disabled={deactivate.isPending}>
          {t("common.cancel")}
        </Button>
        <Button variant="danger" onClick={run} loading={deactivate.isPending} disabled={inUse}>
          {t("categories.deactivateDialog.submit")}
        </Button>
      </div>
    </Dialog>
  );
}
