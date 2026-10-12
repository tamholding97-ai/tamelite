"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { AlertTriangle, ExternalLink, MapPin, MapPinOff, Pencil, Plus, PowerOff, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Dialog } from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { useErrorMessage } from "@/hooks/use-error-message";
import { useBranches, useDeactivateBranch, useUpdateBranch } from "../hooks/use-partners";
import { BranchDialog } from "./branch-dialog";

/** A partner's branches: add, edit (name, address, pin), deactivate / activate. Never deleted. */
export function BranchesDialog({ partner, onClose }) {
  const t = useTranslations();
  const errorMessage = useErrorMessage();
  const { data: branches, isPending } = useBranches(partner?.id);
  const update = useUpdateBranch();
  const deactivate = useDeactivateBranch();
  const [confirm, confirmDialog] = useConfirm();
  const [editing, setEditing] = useState(undefined); // undefined = closed, null = new, object = edit

  if (!partner) return null;
  const toggle = async (branch) => {
    if (!(await confirm({ title: t(branch.isActive ? "confirm.branchDeactivate.title" : "confirm.branchActivate.title", { name: branch.name }), description: t(branch.isActive ? "confirm.branchDeactivate.description" : "confirm.branchActivate.description"), confirmLabel: t(branch.isActive ? "confirm.deactivate" : "confirm.activate") }))) return;
    const done = {
      onSuccess: () => toast.success(t(branch.isActive ? "partners.branches.deactivated" : "partners.branches.activated", { name: branch.name })),
      onError: (err) => toast.error(errorMessage(err)),
    };
    if (branch.isActive) deactivate.mutate({ partnerId: partner.id, id: branch.id }, done);
    else update.mutate({ partnerId: partner.id, id: branch.id, isActive: true }, done);
  };

  return (
    <>
      {confirmDialog}
      <Dialog
        open={editing === undefined}
        onClose={onClose}
        title={t("partners.branches.title", { name: partner.name })}
        description={t("partners.branches.description")}
        closeLabel={t("common.close")}
        wide
      >
        <div className="relative flex max-h-[65vh] flex-col gap-3 overflow-y-auto pe-1">
          {isPending ? (
            <div className="grid h-24 place-items-center">
              <Spinner label={t("common.loading")} />
            </div>
          ) : branches.length === 0 ? (
            <p className="text-muted py-4 text-sm">{t("partners.branches.empty")}</p>
          ) : (
            <ul className="divide-line flex flex-col divide-y">
              {branches.map((branch) => (
                <li key={branch.id} className="flex items-start gap-3 py-3">
                  <span className={`mt-0.5 grid size-8 shrink-0 place-items-center rounded-full ${branch.hasPin ? "bg-brand-soft text-brand" : "bg-warning-soft text-warning"}`}>
                    {branch.hasPin ? <MapPin className="size-4" aria-hidden /> : <MapPinOff className="size-4" aria-hidden />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-2 font-medium">
                      {branch.name}
                      {!branch.isActive && (
                        <Badge tone="neutral" dot>
                          {t("partners.inactive")}
                        </Badge>
                      )}
                    </p>
                    {branch.category && <p className="text-muted text-[13px]">{branch.category.path.join(" › ")}</p>}
                    {branch.address && <p className="text-muted text-[13px]">{branch.address}</p>}
                    {(branch.phones.length > 0 || branch.email) && (
                      <p className="text-muted text-[13px]" dir="ltr">
                        {[...branch.phones, branch.email].filter(Boolean).join(" · ")}
                      </p>
                    )}
                    <p className="text-[13px]">
                      {branch.hasPin ? (
                        <a
                          href={`https://www.google.com/maps/search/?api=1&query=${branch.latitude},${branch.longitude}`}
                          target="_blank"
                          rel="noreferrer"
                          className="text-brand inline-flex items-center gap-1 hover:underline"
                          dir="ltr"
                        >
                          {branch.latitude}, {branch.longitude}
                          <ExternalLink className="size-3" aria-hidden />
                        </a>
                      ) : (
                        <span className="text-warning">{t("partners.branches.noPin")}</span>
                      )}
                      {branch.outsideQatar && (
                        <span className="text-warning ms-2 inline-flex items-center gap-1">
                          <AlertTriangle className="size-3.5" aria-hidden />
                          {t("partners.map.outsideQatar")}
                        </span>
                      )}
                    </p>
                  </div>
                  <div className="flex shrink-0 gap-1">
                    <Button variant="ghost" size="icon" onClick={() => setEditing(branch)} aria-label={t("partners.branches.editLabel", { name: branch.name })}>
                      <Pencil className="size-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => toggle(branch)}
                      loading={(update.isPending || deactivate.isPending) && (update.variables?.id ?? deactivate.variables?.id) === branch.id}
                      aria-label={t(branch.isActive ? "partners.branches.deactivateLabel" : "partners.branches.activateLabel", { name: branch.name })}
                      className={branch.isActive ? "text-warning hover:bg-warning-soft" : undefined}
                    >
                      {branch.isActive ? <PowerOff className="size-4" /> : <RotateCcw className="size-4" />}
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="mt-4 flex justify-between gap-2">
          <Button onClick={() => setEditing(null)}>
            <Plus className="size-4" aria-hidden />
            {t("partners.branches.add")}
          </Button>
          <Button variant="secondary" onClick={onClose}>
            {t("common.close")}
          </Button>
        </div>
      </Dialog>
      <BranchDialog open={editing !== undefined} partner={partner} branch={editing ?? null} onClose={() => setEditing(undefined)} />
    </>
  );
}
