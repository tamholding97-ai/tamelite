"use client";

import { useMemo, useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { Pencil, Percent, Plus, PowerOff, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Panel } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { StatusTabs } from "@/components/ui/status-tabs";
import { Table, Td, Th } from "@/components/ui/table";
import { useErrorMessage } from "@/hooks/use-error-message";
import { useRouter } from "@/i18n/navigation";
import { useOffers, useUpdateOffer } from "../hooks/use-offers";
import { DeactivateOfferDialog } from "./deactivate-offer-dialog";
import { OfferDialog } from "./offer-dialog";
import { OfferState } from "./offers-view";

// A click on a row opens the offer, unless it was on a button / link in it
const isControl = (e) => Boolean(e.target.closest("button, a, input, select, [role=dialog]"));

/**
 * A partner's (or one branch's) offers, with Active / Inactive tabs: add (partner fixed), edit,
 * deactivate (everywhere or at some branches) and activate again. A row opens the offer's page
 * under the partner (or the branch).
 * `branchId`: only the offers valid at that branch; new offers start "only at this branch".
 */
export function OffersList({ partner, branchId, title }) {
  const t = useTranslations();
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  const router = useRouter();
  const [tab, setTab] = useState("active");
  const query = (status) => ({ status, partnerId: partner.id, branchId, page: 1, pageSize: 100, sortBy: "title", sortDir: "asc" });
  const { data, isPending } = useOffers(useMemo(() => query(tab), [tab, partner.id, branchId])); // eslint-disable-line react-hooks/exhaustive-deps -- query only reads these
  // The other tab's count
  const { data: other } = useOffers(useMemo(() => query(tab === "active" ? "inactive" : "active"), [tab, partner.id, branchId])); // eslint-disable-line react-hooks/exhaustive-deps -- as above
  const update = useUpdateOffer();
  const [ask, askDialog] = useConfirm();
  const [editing, setEditing] = useState(undefined); // undefined = closed, null = new, object = edit
  const [confirm, setConfirm] = useState(null);
  const defaults = useMemo(
    () => ({ partnerId: partner.id, ...(branchId ? { allBranches: false, branchIds: [branchId] } : {}) }),
    [partner.id, branchId],
  );
  const atBranch = useMemo(() => (branchId ? [branchId] : undefined), [branchId]);

  const money = (amount, currency) => format.number(amount, { style: "currency", currency, maximumFractionDigits: 2 });
  const count = (status) => (status === tab ? data?.total : other?.total);
  const activate = async (offer) => {
    if (offer.isExpired) {
      toast.info(t("offers.endedChangeDate"));
      return setEditing(offer);
    }
    if (!(await ask({ title: t("confirm.offerActivate.title", { name: offer.title }), description: t("confirm.offerActivate.description"), confirmLabel: t("confirm.activate") }))) return;
    update.mutate(
      { id: offer.id, isActive: true },
      { onSuccess: () => toast.success(t("offers.activated", { name: offer.title })), onError: (err) => toast.error(errorMessage(err)) },
    );
  };

  return (
    <Panel>
      <div className="border-line flex flex-wrap items-center justify-between gap-3 border-b px-5 py-3">
        <div className="flex flex-wrap items-center gap-4">
          <h2 className="text-ink font-semibold">{title}</h2>
          <StatusTabs
            label={title}
            value={tab}
            onChange={setTab}
            options={["active", "inactive"].map((value) => ({
              value,
              label: count(value) === undefined ? t(`offers.${value}`) : `${t(`offers.${value}`)} (${format.number(count(value))})`,
            }))}
          />
        </div>
        <Button onClick={() => setEditing(null)} disabled={!partner.isActive || !partner.category}>
          <Plus className="size-4" aria-hidden />
          {t("offers.add.button")}
        </Button>
      </div>
      {isPending ? (
        <div className="grid h-24 place-items-center">
          <Spinner />
        </div>
      ) : data.items.length === 0 ? (
        <StateMessage icon={Percent} title={t(tab === "active" ? "partners.detail.noOffers" : "offers.emptyInactive")} />
      ) : (
        <Table className="min-w-[860px]">
          <thead>
            <tr>
              <Th>{t("offers.columns.offer")}</Th>
              <Th>{t("partners.detail.where")}</Th>
              <Th className="text-end">{t("offers.columns.price")}</Th>
              <Th>{t("offers.columns.dates")}</Th>
              <Th>{t("offers.columns.state")}</Th>
              <Th className="w-px">
                <span className="sr-only">{t("common.actions")}</span>
              </Th>
            </tr>
          </thead>
          <tbody>
            {data.items.map((o) => (
              <tr
                key={o.id}
                // Its page under the partner (or the branch): the way back stays here
                onClick={(e) => !isControl(e) && router.push(`/partners/${partner.id}${branchId ? `/branches/${branchId}` : ""}/offers/${o.id}`)}
                className="hover:bg-paper/50 cursor-pointer"
              >
                <Td className="font-medium">{o.title}</Td>
                <Td className="text-[13px]">{o.allBranches ? t("offers.fields.allBranches") : o.branches.map((b) => b.name).join(", ")}</Td>
                <Td className="text-end whitespace-nowrap tabular-nums">
                  {o.offerPrice === null ? (
                    <span className="text-muted">—</span>
                  ) : (
                    <>
                      <span className="text-muted me-1.5 text-[13px] line-through">{money(o.originalPrice, o.currency)}</span>
                      <span className="font-semibold">{money(o.offerPrice, o.currency)}</span>
                    </>
                  )}
                </Td>
                <Td className="text-[13px] whitespace-nowrap">
                  {o.validFrom ? format.dateTime(new Date(`${o.validFrom}T00:00:00`), { dateStyle: "medium" }) : t("offers.now")}
                  {" – "}
                  {o.validTo ? format.dateTime(new Date(`${o.validTo}T00:00:00`), { dateStyle: "medium" }) : t("offers.noEnd")}
                </Td>
                <Td className="whitespace-nowrap">
                  <OfferState offer={o} />
                </Td>
                <Td>
                  <div className="flex justify-end gap-0.5">
                    <Button variant="ghost" size="icon" onClick={() => setEditing(o)} aria-label={t("offers.editLabel", { name: o.title })}>
                      <Pencil className="size-4" />
                    </Button>
                    {o.isActive ? (
                      <Button variant="ghost" size="icon" onClick={() => setConfirm(o)} aria-label={t("offers.deactivateLabel", { name: o.title })} className="text-warning hover:bg-warning-soft">
                        <PowerOff className="size-4" />
                      </Button>
                    ) : (
                      <Button variant="ghost" size="icon" onClick={() => activate(o)} loading={update.isPending && update.variables?.id === o.id} aria-label={t("offers.activateLabel", { name: o.title })}>
                        <RotateCcw className="size-4" />
                      </Button>
                    )}
                  </div>
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
      {askDialog}
      <OfferDialog open={editing !== undefined} offer={editing ?? null} defaults={editing === null ? defaults : undefined} lockPartner={partner} onClose={() => setEditing(undefined)} />
      <DeactivateOfferDialog offer={confirm} atBranchIds={atBranch} onClose={() => setConfirm(null)} />
    </Panel>
  );
}
