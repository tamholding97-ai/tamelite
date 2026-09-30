"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { useErrorMessage } from "@/hooks/use-error-message";
import { cn } from "@/lib/cn";
import { usePartnerOptions } from "@/features/partners/hooks/use-partners";
import { useDeactivateOffer, useUpdateOffer } from "../hooks/use-offers";

/**
 * Deactivate an offer everywhere, or only at some of its branches: those branches are taken off the
 * offer and it keeps running at the others (with none left, the whole offer becomes inactive).
 * `atBranchIds`: branches to start with ("only at this branch", from a branch's page).
 */
export function DeactivateOfferDialog({ offer, atBranchIds, onClose }) {
  const t = useTranslations();
  const errorMessage = useErrorMessage();
  const { data: partners } = usePartnerOptions({ enabled: Boolean(offer) });
  const deactivate = useDeactivateOffer();
  const update = useUpdateOffer();
  const [scope, setScope] = useState("all"); // all | some
  const [chosen, setChosen] = useState([]);

  // Where it runs now: every open branch of the partner, or the ones chosen for it
  const partnerBranches = partners?.find((p) => p.id === offer?.partner.id)?.branches ?? [];
  const current = offer ? (offer.allBranches ? partnerBranches : offer.branches.filter((b) => b.isActive)) : [];

  useEffect(() => {
    if (!offer) return;
    const start = (atBranchIds ?? []).filter(Boolean);
    setScope(start.length ? "some" : "all");
    setChosen(start);
  }, [offer, atBranchIds]);

  if (!offer) return null;
  const pending = deactivate.isPending || update.isPending;
  const canChoose = current.length > 1;
  const remaining = current.filter((b) => !chosen.includes(b.id)).map((b) => b.id);
  const done = (key, values) => ({
    onSuccess: () => {
      toast.success(t(key, values));
      onClose();
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const run = () => {
    if (scope === "all" || !canChoose || remaining.length === 0) {
      deactivate.mutate(offer.id, done("offers.deactivateDialog.done", { name: offer.title }));
    } else {
      const names = current.filter((b) => chosen.includes(b.id)).map((b) => b.name).join(", ");
      update.mutate({ id: offer.id, allBranches: false, branchIds: remaining }, done("offers.deactivateDialog.doneAt", { name: offer.title, branches: names }));
    }
  };
  const toggle = (id) => setChosen((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));

  return (
    <Dialog
      open
      onClose={onClose}
      title={t("offers.deactivateDialog.title", { name: offer.title })}
      description={t("offers.deactivateDialog.body", { count: offer.likes })}
      closeLabel={t("common.close")}
    >
      {canChoose && (
        <fieldset className="mb-4 flex flex-col gap-2">
          <legend className="text-ink mb-1 text-sm font-medium">{t("offers.deactivateDialog.where")}</legend>
          <label className="flex items-center gap-2.5 text-sm">
            <input type="radio" className="size-4 accent-[var(--color-brand)]" checked={scope === "all"} onChange={() => setScope("all")} />
            {t("offers.deactivateDialog.everywhere", { count: current.length })}
          </label>
          <label className="flex items-center gap-2.5 text-sm">
            <input type="radio" className="size-4 accent-[var(--color-brand)]" checked={scope === "some"} onChange={() => setScope("some")} />
            {t("offers.deactivateDialog.someBranches")}
          </label>
          {scope === "some" && (
            <div className="ms-7 flex flex-wrap gap-2" role="group" aria-label={t("offers.deactivateDialog.someBranches")}>
              {current.map((b) => {
                const on = chosen.includes(b.id);
                return (
                  <label
                    key={b.id}
                    className={cn("flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 text-sm", on ? "border-warning bg-warning-soft" : "border-line")}
                  >
                    <input type="checkbox" className="size-4 accent-[var(--color-warning)]" checked={on} onChange={() => toggle(b.id)} />
                    {b.name}
                  </label>
                );
              })}
            </div>
          )}
          {scope === "some" && chosen.length > 0 && (
            <p className="text-muted ms-7 text-[13px]">
              {remaining.length
                ? t("offers.deactivateDialog.keepsRunning", { branches: current.filter((b) => remaining.includes(b.id)).map((b) => b.name).join(", ") })
                : t("offers.deactivateDialog.noneLeft")}
            </p>
          )}
        </fieldset>
      )}
      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={onClose} disabled={pending}>
          {t("common.cancel")}
        </Button>
        <Button variant="danger" loading={pending} disabled={scope === "some" && canChoose && chosen.length === 0} onClick={run}>
          {t("offers.deactivateDialog.confirm")}
        </Button>
      </div>
    </Dialog>
  );
}
