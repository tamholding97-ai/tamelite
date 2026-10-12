"use client";

import { useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { AlertCircle, Timer } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Input, Select } from "@/components/ui/input";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { Table, Td, Th } from "@/components/ui/table";
import { useErrorMessage } from "@/hooks/use-error-message";
import { useRedemptionRules, useUpdateRedemptionRule } from "../hooks/use-redemption-rules";

const UNITS = ["day", "week", "month", "year"];

/** How long an offer is blocked for a member after they redeem it, per card type (new card types: 1 month). */
export function RedemptionRulesView() {
  const t = useTranslations("redemptionRules");
  const tc = useTranslations("common");
  const errorMessage = useErrorMessage();
  const { data, isPending, isError, error, refetch } = useRedemptionRules();
  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <Panel>
        <PanelHeader title={t("panelTitle")} description={t("panelDescription")} />
        {isPending ? (
          <div className="grid h-40 place-items-center">
            <Spinner label={tc("loading")} />
          </div>
        ) : isError ? (
          <StateMessage
            icon={AlertCircle}
            title={t("loadFailed")}
            description={errorMessage(error)}
            action={
              <Button variant="secondary" onClick={() => refetch()}>
                {tc("retry")}
              </Button>
            }
          />
        ) : data.items.length === 0 ? (
          <StateMessage icon={Timer} title={t("empty")} />
        ) : (
          <Table className="min-w-[720px]">
            <thead>
              <tr>
                <Th>{t("columns.cardType")}</Th>
                <Th>{t("columns.block")}</Th>
                <Th>{t("columns.updated")}</Th>
                <Th className="w-px">
                  <span className="sr-only">{tc("actions")}</span>
                </Th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((rule) => (
                <RuleRow key={rule.cardType.key} rule={rule} />
              ))}
            </tbody>
          </Table>
        )}
      </Panel>
    </>
  );
}

function RuleRow({ rule }) {
  const t = useTranslations("redemptionRules");
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  const update = useUpdateRedemptionRule();
  const tq = useTranslations("confirm");
  const [confirm, confirmDialog] = useConfirm();
  const [amount, setAmount] = useState(String(rule.amount));
  const [unit, setUnit] = useState(rule.unit);
  const changed = amount !== String(rule.amount) || unit !== rule.unit;
  const valid = /^\d{1,3}$/.test(amount) && Number(amount) <= 365;
  const save = async () => {
    const blockText = Number(amount) === 0 ? t("noBlock") : `${amount} ${t(`units.${unit}`, { count: Number(amount) })}`;
    if (!(await confirm({ title: tq("redemptionRule.title", { name: rule.cardType.name }), description: tq("redemptionRule.description", { rule: blockText }), confirmLabel: t("save") }))) return;
    update.mutate(
      { key: rule.cardType.key, amount: Number(amount), unit },
      { onSuccess: () => toast.success(t("saved", { name: rule.cardType.name })), onError: (err) => toast.error(errorMessage(err)) },
    );
  };
  return (
    <tr>
      <Td>
        <p className="text-ink font-medium">{rule.cardType.name}</p>
        <p className="text-muted font-mono text-[12px]">{rule.cardType.key}</p>
        {!rule.cardType.isActive && <Badge tone="neutral">{t("inactiveType")}</Badge>}
      </Td>
      <Td>
        <div className="flex items-center gap-2">
          <Input
            type="number"
            min={0}
            max={365}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className="w-24"
            aria-label={t("amountLabel", { name: rule.cardType.name })}
            aria-invalid={!valid}
          />
          <Select value={unit} onChange={(e) => setUnit(e.target.value)} className="w-36" aria-label={t("unitLabel", { name: rule.cardType.name })}>
            {UNITS.map((u) => (
              <option key={u} value={u}>
                {t(`units.${u}`, { count: Number(amount) || 0 })}
              </option>
            ))}
          </Select>
          {valid && Number(amount) === 0 && <span className="text-muted text-[13px]">{t("noBlock")}</span>}
        </div>
      </Td>
      <Td className="text-muted text-[13px] whitespace-nowrap">
        {format.dateTime(new Date(rule.updatedAt), { dateStyle: "medium" })}
        {rule.updatedBy ? ` · ${rule.updatedBy}` : ""}
      </Td>
      <Td>
        <Button size="sm" onClick={save} disabled={!changed || !valid} loading={update.isPending}>
          {t("save")}
        </Button>
        {confirmDialog}
      </Td>
    </tr>
  );
}
