"use client";

import { useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { AlertCircle, CalendarClock, Pencil, Plus, PowerOff, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Dialog } from "@/components/ui/dialog";
import { Panel } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { StatusTabs } from "@/components/ui/status-tabs";
import { Table, Td, Th } from "@/components/ui/table";
import { useErrorMessage } from "@/hooks/use-error-message";
import { useDeactivatePeriod, usePeriods, useUpdatePeriod } from "../hooks/use-periods";
import { PeriodDialog } from "./period-dialog";

/**
 * Periods: the membership lengths card types can be offered for (1 month, 3 months, …). Super
 * admins add, edit and deactivate them; nothing is deleted. The system "No period" (free cards)
 * isn't listed.
 */
export function PeriodsView() {
  const t = useTranslations();
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  const { data, isPending, isError, error, refetch } = usePeriods();
  const all = (data ?? []).filter((p) => !p.isSystem);
  const [tab, setTab] = useState("active"); // active | inactive
  const counts = { active: all.filter((p) => p.isActive).length, inactive: all.filter((p) => !p.isActive).length };
  const periods = all.filter((p) => (tab === "active" ? p.isActive : !p.isActive));
  const deactivate = useDeactivatePeriod();
  const update = useUpdatePeriod();
  const [confirm, confirmDialog] = useConfirm();

  const [editing, setEditing] = useState(undefined); // undefined = closed, null = new, object = edit
  const [deactivating, setDeactivating] = useState(null);

  const closeDeactivate = () => {
    deactivate.reset();
    setDeactivating(null);
  };
  const confirmDeactivate = () =>
    deactivate.mutate(deactivating.key, {
      onSuccess: () => {
        toast.success(t("periods.deactivateDialog.done", { name: deactivating.name }));
        closeDeactivate();
      },
      onError: (err) => toast.error(errorMessage(err)),
    });
  const activate = async (period) => {
    if (await confirm({ title: t("confirm.periodActivate.title", { name: period.name }), description: t("confirm.periodActivate.description"), confirmLabel: t("confirm.activate") })) activateNow(period);
  };
  const activateNow = (period) =>
    update.mutate(
      { key: period.key, isActive: true },
      {
        onSuccess: () => toast.success(t("periods.activated", { name: period.name })),
        onError: (err) => toast.error(errorMessage(err)),
      },
    );

  return (
    <>
      {confirmDialog}
      <PageHeader
        title={t("periods.title")}
        description={t("periods.description")}
        actions={
          <Button onClick={() => setEditing(null)}>
            <Plus className="size-4" aria-hidden />
            {t("periods.addButton")}
          </Button>
        }
      />

      <Panel>
        <div className="border-line border-b px-5 py-3">
          <StatusTabs
            label={t("periods.columns.status")}
            value={tab}
            onChange={setTab}
            options={["active", "inactive"].map((value) => ({
              value,
              label: data ? `${t(`periods.${value}`)} (${format.number(counts[value])})` : t(`periods.${value}`),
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
            title={t("periods.loadFailed")}
            description={errorMessage(error)}
            action={
              <Button variant="secondary" onClick={() => refetch()}>
                {t("common.retry")}
              </Button>
            }
          />
        ) : periods.length === 0 ? (
          tab === "active" ? (
            <StateMessage
              icon={CalendarClock}
              title={t("periods.empty")}
              description={t("periods.emptyHint")}
              action={<Button onClick={() => setEditing(null)}>{t("periods.addButton")}</Button>}
            />
          ) : (
            <StateMessage icon={CalendarClock} title={t("periods.emptyInactive")} description={t("periods.emptyInactiveHint")} />
          )
        ) : (
          <Table className="min-w-[640px]">
            <thead>
              <tr>
                <Th>{t("periods.columns.name")}</Th>
                <Th>{t("periods.columns.length")}</Th>
                <Th className="text-end">{t("periods.columns.plans")}</Th>
                <Th className="text-end">{t("periods.columns.members")}</Th>
                <Th>{t("periods.columns.status")}</Th>
                <Th className="w-px">
                  <span className="sr-only">{t("common.actions")}</span>
                </Th>
              </tr>
            </thead>
            <tbody>
              {periods.map((period) => (
                <tr key={period.key} className="hover:bg-paper/50">
                  <Td>
                    <p className="font-semibold">{period.name}</p>
                    <p className="text-muted text-[13px]" dir="auto">
                      {period.nameEn} · {period.nameAr}
                    </p>
                  </Td>
                  <Td className="whitespace-nowrap">
                    {period.months === null ? t("periods.neverEnds") : t("periods.months", { count: period.months })}
                  </Td>
                  <Td className="text-end tabular-nums">{format.number(period.planCount)}</Td>
                  <Td className="text-end tabular-nums">{format.number(period.memberCount)}</Td>
                  <Td>
                    <Badge tone={period.isActive ? "success" : "neutral"} dot>
                      {period.isActive ? t("periods.active") : t("periods.inactive")}
                    </Badge>
                  </Td>
                  <Td>
                    <div className="flex justify-end gap-1">
                      <Button variant="ghost" size="icon" onClick={() => setEditing(period)} aria-label={t("periods.editLabel", { name: period.name })}>
                        <Pencil className="size-4" />
                      </Button>
                      {period.isActive ? (
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => setDeactivating(period)}
                          aria-label={t("periods.deactivateLabel", { name: period.name })}
                          className="text-danger hover:bg-danger-soft"
                        >
                          <PowerOff className="size-4" />
                        </Button>
                      ) : (
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => activate(period)}
                          loading={update.isPending && update.variables?.key === period.key}
                          aria-label={t("periods.activateLabel", { name: period.name })}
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

      <PeriodDialog open={editing !== undefined} period={editing ?? null} onClose={() => setEditing(undefined)} />

      {deactivating && (
        <Dialog
          open
          onClose={closeDeactivate}
          title={t("periods.deactivateDialog.title", { name: deactivating.name })}
          description={t("periods.deactivateDialog.body", { plans: deactivating.planCount, members: deactivating.memberCount })}
          closeLabel={t("common.close")}
        >
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={closeDeactivate} disabled={deactivate.isPending}>
              {t("common.cancel")}
            </Button>
            <Button variant="danger" onClick={confirmDeactivate} loading={deactivate.isPending}>
              {t("periods.deactivateDialog.submit")}
            </Button>
          </div>
        </Dialog>
      )}
    </>
  );
}
