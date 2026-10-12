"use client";

import { useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { Ban, ExternalLink } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { controlClass } from "@/components/ui/input";
import { useErrorMessage } from "@/hooks/use-error-message";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/cn";
import { useVoidRedemption } from "../hooks/use-redemptions";
import { REDEMPTION_TONE } from "./redemptions-view";
import { formatCardNumber } from "@/lib/card-number";

/** Everything about one redemption; a redeemed one can be voided (kept, with the reason). */
export function RedemptionDialog({ redemption, onClose }) {
  const t = useTranslations("redemptions");
  const tc = useTranslations("common");
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  const voidIt = useVoidRedemption();
  const [r, setR] = useState(redemption);
  const [voiding, setVoiding] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState(null);
  const dt = (v) => (v ? format.dateTime(new Date(v), { dateStyle: "medium", timeStyle: "short" }) : "—");
  const money = (v) => (v === null ? "—" : `${r.currency} ${format.number(v, { maximumFractionDigits: 2 })}`);

  const row = (label, value, ltr = false) => (
    <div className="grid grid-cols-1 gap-x-3 gap-y-0.5 py-1.5 text-sm sm:grid-cols-[11rem_minmax(0,1fr)]">
      <dt className="text-muted">{label}</dt>
      <dd className="text-ink min-w-0 [overflow-wrap:anywhere]" dir={ltr ? "ltr" : undefined}>
        {value === null || value === undefined || value === "" ? "—" : value}
      </dd>
    </div>
  );
  const section = (title, children) => (
    <section>
      <h3 className="text-muted mb-1 text-[12px] font-semibold tracking-wide uppercase">{title}</h3>
      <dl className="divide-line divide-y">{children}</dl>
    </section>
  );

  const submitVoid = () => {
    if (reason.trim().length < 3) return setError(t("void.reasonRequired"));
    voidIt.mutate(
      { id: r.id, reason: reason.trim() },
      {
        onSuccess: (saved) => {
          toast.success(t("void.done", { reference: saved.reference }));
          setR(saved);
          setVoiding(false);
        },
        onError: (err) => setError(errorMessage(err)),
      },
    );
  };

  return (
    <Dialog open onClose={onClose} title={t("dialogTitle", { reference: r.reference })} closeLabel={tc("close")} wide>
      <div className="flex flex-col gap-5">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={REDEMPTION_TONE[r.status]} dot>
            {t(`status.${r.status}`)}
          </Badge>
          {r.redeemedAt && <span className="text-muted text-[13px]">{dt(r.redeemedAt)}</span>}
        </div>

        {section(
          t("sections.who"),
          <>
            {row(t("fields.member"), r.member.name)}
            {row(t("fields.cardNumber"), formatCardNumber(r.member.cardNumber), true)}
            {row(t("fields.cardType"), r.member.cardType)}
            {row(t("fields.email"), r.member.email, true)}
            {row(t("fields.phone"), r.member.phone, true)}
          </>,
        )}
        {section(
          t("sections.what"),
          <>
            {row(t("fields.offer"), r.offer.titleEn)}
            {row(t("fields.offerAr"), <span dir="rtl">{r.offer.titleAr}</span>)}
            {row(t("fields.prices"), `${money(r.originalPrice)} → ${money(r.offerPrice)}`)}
            {row(t("fields.savings"), money(r.savings))}
          </>,
        )}
        {section(
          t("sections.where"),
          <>
            {row(
              t("fields.partner"),
              <Link href={`/partners/${r.partner.id}`} className="text-brand inline-flex items-center gap-1 hover:underline">
                {r.partner.name}
                <ExternalLink className="size-3.5" aria-hidden />
              </Link>,
            )}
            {row(t("fields.branch"), r.branch?.name)}
            {row(
              t("fields.location"),
              r.location ? (
                <a
                  href={`https://www.google.com/maps?q=${r.location.latitude},${r.location.longitude}`}
                  target="_blank"
                  rel="noreferrer"
                  className="text-brand hover:underline"
                  dir="ltr"
                >
                  {r.location.latitude}, {r.location.longitude}
                </a>
              ) : (
                t("fields.noLocation")
              ),
            )}
            {row(t("fields.distance"), r.location?.distanceM != null ? t("distance", { m: r.location.distanceM }) : null)}
          </>,
        )}
        {section(
          t("sections.when"),
          <>
            {row(t("fields.claimedAt"), dt(r.claimedAt))}
            {row(t("fields.redeemedAt"), dt(r.redeemedAt))}
            {row(t("fields.availableAgainAt"), r.status === "redeemed" ? dt(r.availableAgainAt) : null)}
            {row(t("fields.source"), t(`source.${r.source}`))}
            {row(t("fields.scannedBy"), r.scannedBy ? `${r.scannedBy.name} · ${r.scannedBy.email}` : null)}
          </>,
        )}
        {section(
          t("sections.device"),
          <>
            {row(t("fields.platform"), [r.device.platform, r.device.appVersion].filter(Boolean).join(" · "))}
            {row(t("fields.deviceId"), r.device.id, true)}
            {row(t("fields.ip"), r.device.ip, true)}
            {row(t("fields.language"), r.device.language)}
            {row(t("fields.key"), <span className="font-mono text-[12px]">{r.idempotencyKey}</span>, true)}
          </>,
        )}
        {r.status === "void" &&
          section(
            t("sections.void"),
            <>
              {row(t("fields.voidedAt"), dt(r.voidedAt))}
              {row(t("fields.voidedBy"), r.voidedBy)}
              {row(t("fields.voidReason"), r.voidReason)}
            </>,
          )}

        {r.status === "redeemed" &&
          (voiding ? (
            <div className="border-line rounded-xl border p-4">
              <p className="text-ink text-sm font-medium">{t("void.explain")}</p>
              <Field label={t("void.reason")} htmlFor="void-reason" className="mt-3">
                <textarea id="void-reason" rows={3} maxLength={500} className={cn(controlClass, "h-auto py-2")} value={reason} onChange={(e) => setReason(e.target.value)} />
              </Field>
              {error && (
                <p role="alert" className="text-danger mt-2 text-sm">
                  {error}
                </p>
              )}
              <div className="mt-3 flex justify-end gap-2">
                <Button variant="secondary" onClick={() => setVoiding(false)}>
                  {tc("cancel")}
                </Button>
                <Button className="bg-danger hover:bg-danger/90" loading={voidIt.isPending} onClick={submitVoid}>
                  <Ban className="size-4" aria-hidden />
                  {t("void.confirm")}
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex justify-end">
              <Button variant="secondary" className="text-danger" onClick={() => setVoiding(true)}>
                <Ban className="size-4" aria-hidden />
                {t("void.button")}
              </Button>
            </div>
          ))}
      </div>
    </Dialog>
  );
}
