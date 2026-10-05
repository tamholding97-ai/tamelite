"use client";

import { useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { AlertCircle, Crown, Layers, Pencil, Plus, PowerOff, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Panel } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { StatusTabs } from "@/components/ui/status-tabs";
import { Table, Td, Th } from "@/components/ui/table";
import { useErrorMessage } from "@/hooks/use-error-message";
import { CardTypeBadge } from "@/features/card-requests/components/card-badges";
import { Link } from "@/i18n/navigation";
import { useCardTypes, useDeactivateCardType, useUpdateCardType } from "../hooks/use-card-types";
import { CardTypeDialog } from "./card-type-dialog";

export function CardTypesView() {
  const t = useTranslations();
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  const { data: cardTypes, isPending, isError, error, refetch } = useCardTypes({ includeInactive: true });
  const deactivate = useDeactivateCardType();
  const update = useUpdateCardType();

  const [tab, setTab] = useState("active"); // active | inactive
  const [editing, setEditing] = useState(undefined); // undefined = closed, null = new, object = edit
  const [deactivating, setDeactivating] = useState(null);

  const closeDeactivate = () => {
    deactivate.reset();
    setDeactivating(null);
  };
  const confirmDeactivate = () =>
    deactivate.mutate(deactivating.id, {
      onSuccess: () => {
        toast.success(t("cardTypes.deactivateDialog.done", { name: deactivating.name }));
        closeDeactivate();
      },
      onError: (err) => toast.error(errorMessage(err)),
    });
  const activate = (type) =>
    update.mutate(
      { id: type.id, isActive: true },
      {
        onSuccess: () => toast.success(t("cardTypes.activated", { name: type.name })),
        onError: (err) => toast.error(errorMessage(err)),
      },
    );

  const counts = {
    active: (cardTypes ?? []).filter((c) => c.isActive).length,
    inactive: (cardTypes ?? []).filter((c) => !c.isActive).length,
  };
  const shown = (cardTypes ?? []).filter((c) => (tab === "active" ? c.isActive : !c.isActive));

  const priceText = (type) => {
    if (type.isFree) return t("cardTypes.free");
    if (type.prices.length === 0) return <span className="text-muted">{t("cardTypes.noPrices")}</span>;
    return (
      <ul className="flex flex-col gap-0.5 text-[13px]">
        {type.prices.map((p) => (
          <li key={p.periodKey}>
            <span className="text-muted">{p.periodName}:</span>{" "}
            {p.discountPercent > 0 && <s className="text-muted me-1">{format.number(p.price)}</s>}
            <span className="font-semibold">{t("cardTypes.qar", { amount: format.number(p.finalPrice) })}</span>
            {p.discountPercent > 0 && <span className="text-success ms-1 text-xs font-semibold">−{format.number(p.discountPercent)}%</span>}
          </li>
        ))}
      </ul>
    );
  };

  return (
    <>
      <PageHeader
        title={t("cardTypes.title")}
        description={t("cardTypes.description")}
        actions={
          <div className="flex flex-wrap gap-2">
            <Link
              href="/subscription-plans"
              className="inline-flex h-10 items-center gap-2 rounded-[var(--radius-control)] border border-line bg-surface px-4 text-sm font-medium text-ink hover:bg-paper"
            >
              <Crown className="size-4" aria-hidden />
              {t("cardTypes.viewPlans")}
            </Link>
            <Button onClick={() => setEditing(null)}>
              <Plus className="size-4" aria-hidden />
              {t("cardTypes.addButton")}
            </Button>
          </div>
        }
      />

      <Panel>
        <div className="border-line border-b px-5 py-3">
          <StatusTabs
            label={t("cardTypes.columns.status")}
            value={tab}
            onChange={setTab}
            options={["active", "inactive"].map((value) => ({
              value,
              label: cardTypes ? `${t(`cardTypes.${value}`)} (${format.number(counts[value])})` : t(`cardTypes.${value}`),
            }))}
          />
        </div>
        {isPending ? (
          <div className="grid h-48 place-items-center">
            <Spinner label={t("common.loading")} />
          </div>
        ) : isError ? (
          <StateMessage
            icon={AlertCircle}
            title={t("cardTypes.loadFailed")}
            description={errorMessage(error)}
            action={<Button variant="secondary" onClick={() => refetch()}>{t("common.retry")}</Button>}
          />
        ) : shown.length === 0 ? (
          tab === "active" ? (
            <StateMessage
              icon={Layers}
              title={t("cardTypes.empty")}
              description={t("cardTypes.emptyHint")}
              action={<Button onClick={() => setEditing(null)}>{t("cardTypes.addButton")}</Button>}
            />
          ) : (
            <StateMessage icon={Layers} title={t("cardTypes.emptyInactive")} description={t("cardTypes.emptyInactiveHint")} />
          )
        ) : (
          <Table className="min-w-[720px]">
            <thead>
              <tr>
                <Th className="w-px whitespace-nowrap">{t("cardTypes.columns.priority")}</Th>
                <Th>{t("cardTypes.columns.name")}</Th>
                <Th>{t("cardTypes.columns.price")}</Th>
                <Th className="text-end">{t("cardTypes.columns.members")}</Th>
                <Th>{t("cardTypes.columns.status")}</Th>
                <Th className="w-px">
                  <span className="sr-only">{t("common.actions")}</span>
                </Th>
              </tr>
            </thead>
            <tbody>
              {shown.map((type) => (
                <tr key={type.id} className="hover:bg-paper/50">
                  <Td className="text-center font-semibold tabular-nums" title={t("cardTypes.fields.priorityHint")}>
                    {type.priority}
                  </Td>
                  <Td>
                    <div className="flex items-start gap-2.5">
                      <span className="mt-0.5 text-lg leading-none" aria-hidden>
                        {type.icon || "💳"}
                      </span>
                      <div className="flex flex-col items-start gap-1">
                        <div className="flex items-center gap-2">
                          <CardTypeBadge type={type.key} name={type.name} />
                          {type.isPopular && <Badge tone="brand">{t("plans.popular")}</Badge>}
                        </div>
                        {(type.tagline || type.description) && <p className="text-[13px] text-muted">{type.tagline || type.description}</p>}
                      </div>
                    </div>
                  </Td>
                  <Td className="whitespace-nowrap">{priceText(type)}</Td>
                  <Td className="text-end tabular-nums">{format.number(type.memberCount)}</Td>
                  <Td>
                    <Badge tone={type.isActive ? "success" : "neutral"} dot>
                      {type.isActive ? t("cardTypes.active") : t("cardTypes.inactive")}
                    </Badge>
                  </Td>
                  <Td>
                    <div className="flex justify-end gap-1">
                      <Button variant="ghost" size="icon" onClick={() => setEditing(type)} aria-label={`${t("cardTypes.edit")} ${type.name}`}>
                        <Pencil className="size-4" />
                      </Button>
                      {type.isActive ? (
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => setDeactivating(type)}
                          aria-label={t("cardTypes.deactivateLabel", { name: type.name })}
                          className="text-danger hover:bg-danger-soft"
                        >
                          <PowerOff className="size-4" />
                        </Button>
                      ) : (
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => activate(type)}
                          loading={update.isPending && update.variables?.id === type.id}
                          aria-label={t("cardTypes.activateLabel", { name: type.name })}
                        >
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
      </Panel>

      <CardTypeDialog open={editing !== undefined} cardType={editing ?? null} onClose={() => setEditing(undefined)} />

      {deactivating && (
        <Dialog
          open
          onClose={closeDeactivate}
          title={t("cardTypes.deactivateDialog.title", { name: deactivating.name })}
          description={t("cardTypes.deactivateDialog.body", { count: deactivating.memberCount })}
          closeLabel={t("common.close")}
        >
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={closeDeactivate} disabled={deactivate.isPending}>
              {t("common.cancel")}
            </Button>
            <Button variant="danger" onClick={confirmDeactivate} loading={deactivate.isPending}>
              {t("cardTypes.deactivateDialog.submit")}
            </Button>
          </div>
        </Dialog>
      )}
    </>
  );
}
