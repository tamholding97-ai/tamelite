"use client";

import { useEffect, useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Select } from "@/components/ui/input";
import { useErrorMessage } from "@/hooks/use-error-message";
import { MEMBERSHIP_PERIODS, nextPeriod, todayIso } from "@/lib/membership";
import { useRenewMember } from "../hooks/use-members";

const dayFormat = { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" };
const toDate = (iso) => new Date(`${iso}T00:00:00Z`);

/**
 * Super admin renews a membership. Shows when the new period would start and end: the day after
 * the current end date if it hasn't passed, otherwise today. `member` null = closed.
 */
export function RenewDialog({ member, onClose }) {
  const t = useTranslations();
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  const renew = useRenewMember();
  const [period, setPeriod] = useState("");

  useEffect(() => {
    // Start from the member's current period (a renewal usually repeats it)
    if (member) setPeriod(member.membershipPeriod && member.membershipPeriod !== "lifetime" ? member.membershipPeriod : "");
  }, [member]);

  if (!member) return null;

  const preview = period ? nextPeriod(period, { today: todayIso(), currentEnd: member.membershipEnd }) : null;
  const day = (iso) => format.dateTime(toDate(iso), dayFormat);

  const close = () => {
    renew.reset();
    onClose();
  };
  const confirm = () =>
    renew.mutate(
      { id: member.id, period },
      {
        onSuccess: (saved) => {
          toast.success(
            saved.membershipEnd
              ? t("members.renew.done", { name: saved.name, end: day(saved.membershipEnd) })
              : t("members.renew.doneLifetime", { name: saved.name }),
          );
          close();
        },
        onError: (error) => toast.error(errorMessage(error)),
      },
    );

  return (
    <Dialog open onClose={close} title={t("members.renew.title", { name: member.name })} description={t("members.renew.description")} closeLabel={t("common.close")}>
      <div className="flex flex-col gap-4">
        {member.membershipEnd && (
          <p className="text-sm text-muted">
            {t(member.daysLeft >= 0 ? "members.renew.currentEnds" : "members.renew.currentEnded", { end: day(member.membershipEnd) })}
          </p>
        )}
        <Field label={t("membership.fields.period")} htmlFor="renew-period">
          <Select id="renew-period" value={period} onChange={(e) => setPeriod(e.target.value)}>
            <option value="">{t("membership.choosePeriod")}</option>
            {MEMBERSHIP_PERIODS.map((p) => (
              <option key={p} value={p}>
                {t(`membership.periods.${p}`)}
              </option>
            ))}
          </Select>
        </Field>
        {preview && (
          <dl className="grid grid-cols-2 gap-3 rounded-[var(--radius-control)] border border-line bg-paper/60 p-3 text-sm">
            <div>
              <dt className="text-xs text-muted">{t("membership.fields.newStart")}</dt>
              <dd className="font-medium">{day(preview.start)}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted">{t("membership.fields.newEnd")}</dt>
              <dd className="font-medium">{preview.end ? day(preview.end) : t("membership.periods.lifetime")}</dd>
            </div>
          </dl>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={close} disabled={renew.isPending}>
            {t("common.cancel")}
          </Button>
          <Button onClick={confirm} loading={renew.isPending} disabled={!period}>
            {t("members.renew.submit")}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
