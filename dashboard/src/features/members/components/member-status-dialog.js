"use client";

import { useEffect, useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Select } from "@/components/ui/input";
import { useErrorMessage } from "@/hooks/use-error-message";
import { cn } from "@/lib/cn";
import { useCardTypes } from "@/features/card-types/hooks/use-card-types";
import { useChangeMemberStatus } from "../hooks/use-members";

// New status -> message keys under members.statusDialog
const KEYS = { active: "reactivate", suspended: "suspend", deactivated: "deactivate" };
const TONES = { active: "success", waiting: "warning", suspended: "danger", expired: "warning", deactivated: "neutral", deleted: "neutral" };

/** The statuses a super admin can move a member to from their current one. */
export function statusTargets(member) {
  switch (member.status) {
    case "deleted":
      return []; // closed by the member in the app: kept for the record
    case "expired":
      return ["deactivated"]; // back to active through Renew (a new period)
    case "deactivated":
      return ["active"];
    default:
      return ["active", "suspended", "deactivated"].filter((s) => s !== member.status);
  }
}

/**
 * Super admin changes a member's status (active, suspended, deactivated). Only the status changes;
 * nothing is removed. Activating a member who has no membership yet (e.g. "waiting") asks for the
 * card type and period and starts it. `member` null = closed.
 */
export function MemberStatusDialog({ member, onClose }) {
  const t = useTranslations();
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  const mutation = useChangeMemberStatus();
  const { data: cardTypes = [] } = useCardTypes({ enabled: Boolean(member) });
  const [status, setStatus] = useState("");
  const [cardType, setCardType] = useState("");
  const [period, setPeriod] = useState("");
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!member) return;
    const targets = statusTargets(member);
    setStatus(targets.length === 1 ? targets[0] : "");
    setCardType(member.cardType ?? "");
    setPeriod("");
    setError(null);
  }, [member]);

  if (!member) return null;

  const targets = statusTargets(member);
  // Activating without a membership: choose the card type and period now
  const needsMembership = status === "active" && !member.membershipPeriod;
  const type = cardTypes.find((c) => c.key === cardType);
  const needsPeriod = needsMembership && type && !type.isFree;
  const ready = status && (!needsMembership || (type && (!needsPeriod || period)));
  const vars = { name: member.name, email: member.email ?? member.phone ?? "" };
  const key = status === "active" && ["waiting", "deactivated", "suspended"].includes(member.status) ? (member.status === "waiting" ? "activate" : "reactivate") : KEYS[status];

  const close = () => {
    mutation.reset();
    onClose();
  };
  const confirm = () => {
    setError(null);
    mutation.mutate(
      { id: member.id, status, ...(needsMembership ? { cardType, period: needsPeriod ? period : null } : {}) },
      {
        onSuccess: (saved) => {
          toast.success(t("members.changeStatus.done", { name: saved.name, status: t(`members.status.${saved.status}`) }));
          close();
        },
        onError: (err) => setError(errorMessage(err)),
      },
    );
  };

  return (
    <Dialog open onClose={close} title={t("members.changeStatus.title", { name: member.name })} closeLabel={t("common.close")}>
      <div className="flex flex-col gap-4">
        <p className="flex items-center gap-2 text-sm text-muted">
          {t("members.changeStatus.current")}
          <Badge tone={TONES[member.status] ?? "neutral"} dot>
            {t(`members.status.${member.status}`)}
          </Badge>
        </p>

        {targets.length === 0 ? (
          <p className="text-sm text-muted">{t("members.changeStatus.nothing")}</p>
        ) : (
          <div role="radiogroup" aria-label={t("members.changeStatus.newStatus")} className="flex flex-col gap-2">
            <p className="text-sm font-medium text-ink">{t("members.changeStatus.newStatus")}</p>
            {targets.map((target) => (
              <label
                key={target}
                className={cn(
                  "flex cursor-pointer items-start gap-3 rounded-[var(--radius-control)] border px-3 py-2.5",
                  status === target ? "border-brand bg-brand-soft/40" : "border-line hover:bg-paper/60",
                )}
              >
                <input
                  type="radio"
                  name="member-status"
                  value={target}
                  checked={status === target}
                  onChange={() => setStatus(target)}
                  className="mt-1 size-4 accent-[var(--color-brand)]"
                />
                <span>
                  <Badge tone={TONES[target]} dot>
                    {t(`members.status.${target}`)}
                  </Badge>
                  <span className="mt-1 block text-[13px] text-muted">{t(`members.changeStatus.hints.${target}`)}</span>
                </span>
              </label>
            ))}
          </div>
        )}
        {member.status === "expired" && <p className="text-[13px] text-muted">{t("members.changeStatus.expiredHint")}</p>}

        {needsMembership && (
          <div className="flex flex-col gap-3 rounded-[var(--radius-control)] border border-line bg-paper/60 p-3">
            <p className="text-[13px] text-muted">{t("members.changeStatus.startMembership")}</p>
            <Field label={t("members.fields.cardType")} htmlFor="ms-card-type">
              <Select
                id="ms-card-type"
                value={cardType}
                onChange={(e) => {
                  setCardType(e.target.value);
                  setPeriod("");
                }}
              >
                <option value="">{t("cardRequests.add.chooseType")}</option>
                {cardTypes.map((c) => (
                  <option key={c.key} value={c.key}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </Field>
            {type?.isFree && <p className="text-[13px] text-muted">{t("membership.freeNoPeriod")}</p>}
            {needsPeriod && (
              <Field label={t("membership.fields.period")} htmlFor="ms-period">
                <Select id="ms-period" value={period} onChange={(e) => setPeriod(e.target.value)}>
                  <option value="">{t("membership.choosePeriod")}</option>
                  {type.prices.map((p) => (
                    <option key={p.periodKey} value={p.periodKey}>
                      {p.periodName} · {t("cardTypes.qar", { amount: format.number(p.finalPrice) })}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
          </div>
        )}

        {status && !needsMembership && <p className="text-[13px] text-muted">{t(`members.statusDialog.${key}.body`, vars)}</p>}
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}

        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={close} disabled={mutation.isPending}>
            {t("common.cancel")}
          </Button>
          {targets.length > 0 && (
            <Button
              variant={status && status !== "active" ? "danger" : "primary"}
              onClick={confirm}
              loading={mutation.isPending}
              disabled={!ready}
            >
              {t("members.changeStatus.submit")}
            </Button>
          )}
        </div>
      </div>
    </Dialog>
  );
}
