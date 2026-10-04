"use client";

import { useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { Check, ExternalLink, X } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { controlClass } from "@/components/ui/input";
import { useErrorMessage } from "@/hooks/use-error-message";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/cn";
import { useApproveApplication, useRejectApplication } from "../hooks/use-partner-applications";

const TONE = { pending: "warning", approved: "success", rejected: "neutral" };

/** One application: everything the business sent, and (while pending) approve or reject. */
export function ApplicationDialog({ application, onClose }) {
  const t = useTranslations("partnerApplications");
  const tc = useTranslations("common");
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  const approve = useApproveApplication();
  const reject = useRejectApplication();
  const [deciding, setDeciding] = useState(null); // "approve" | "reject"
  const [note, setNote] = useState("");
  const [error, setError] = useState(null);
  // Just approved here: show what to do next instead of closing
  const [approved, setApproved] = useState(null);
  const a = approved ?? application;

  const decide = () => {
    const mutation = deciding === "approve" ? approve : reject;
    mutation.mutate(
      { id: a.id, note: note.trim() },
      {
        onSuccess: (saved) => {
          if (deciding === "approve") {
            setApproved(saved);
            setDeciding(null);
            return;
          }
          toast.success(t("rejectedToast", { name: saved.businessName }));
          onClose();
        },
        onError: (err) => setError(errorMessage(err)),
      },
    );
  };

  const row = (label, value, ltr = false) => (
    <div className="grid grid-cols-[10rem_1fr] gap-3 py-1.5 text-sm">
      <dt className="text-muted">{label}</dt>
      <dd className="text-ink break-words" dir={ltr ? "ltr" : undefined}>
        {value || "—"}
      </dd>
    </div>
  );

  return (
    <Dialog open onClose={onClose} title={a.businessName} closeLabel={tc("close")} wide>
      <div className="flex flex-col gap-4">
        {approved?.partner && (
          <div role="status" className="border-success/40 bg-success-soft/60 rounded-xl border px-4 py-3">
            <p className="text-ink font-semibold">{t("approvedTitle", { name: approved.businessName })}</p>
            <p className="text-ink/80 mt-1 text-sm">{t("approvedText", { code: approved.partner.code ?? "—" })}</p>
            <ol className="text-ink/80 mt-2 list-decimal ps-5 text-sm">
              <li>{t("approvedSteps.pictures")}</li>
              <li>{t("approvedSteps.branch")}</li>
              <li>{t("approvedSteps.activate")}</li>
              <li>{t("approvedSteps.offers")}</li>
            </ol>
            <Link href={`/partners/${approved.partner.id}`} className="text-brand mt-3 inline-flex items-center gap-1.5 text-sm font-semibold hover:underline">
              <ExternalLink className="size-4" aria-hidden />
              {t("setUpPartner")}
            </Link>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={TONE[a.status]} dot>
            {t(`status.${a.status}`)}
          </Badge>
          <span className="text-muted text-[13px]">
            {t("submittedAt", { date: format.dateTime(new Date(a.createdAt), { dateStyle: "medium", timeStyle: "short" }) })}
            {a.member ? ` · ${t("byMember", { name: a.member.name })}` : ""}
          </span>
        </div>
        <dl className="divide-line divide-y">
          {row(t("fields.category"), a.category?.path.join(" › "))}
          {row(t("fields.locations"), format.number(a.locationsCount))}
          {row(t("fields.contact"), a.contactName)}
          {row(t("fields.phone"), a.phone, true)}
          {row(t("fields.email"), a.email, true)}
          {row(
            t("fields.website"),
            a.website ? (
              <a href={/^https?:\/\//.test(a.website) ? a.website : `https://${a.website}`} target="_blank" rel="noreferrer" className="text-brand hover:underline">
                {a.website}
              </a>
            ) : null,
            true,
          )}
          {row(t("fields.about"), a.about ? <span className="whitespace-pre-line">{a.about}</span> : null)}
          {a.status !== "pending" && row(t("fields.decidedBy"), `${a.reviewedBy ?? "—"} · ${a.reviewedAt ? format.dateTime(new Date(a.reviewedAt), { dateStyle: "medium" }) : ""}`)}
          {a.status !== "pending" && a.reviewNote && row(t("fields.note"), a.reviewNote)}
        </dl>

        {a.status === "approved" && a.partner && !approved && (
          <div className="border-line bg-brand-soft/30 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border px-4 py-3">
            <span className="text-muted inline-flex items-center gap-1.5 text-sm">
              {t("partnerCode")}
              <span className="bg-ink/6 text-ink rounded-md px-1.5 py-0.5 font-mono text-[13px] font-semibold tracking-widest" dir="ltr">{a.partner.code ?? "—"}</span>
            </span>
            {!a.partner.isActive && <Badge tone="neutral">{t("partnerInactive")}</Badge>}
            <Link href={`/partners/${a.partner.id}`} className="text-brand ms-auto inline-flex items-center gap-1.5 text-sm font-semibold hover:underline">
              <ExternalLink className="size-4" aria-hidden />
              {t("openPartner", { name: a.partner.name })}
            </Link>
          </div>
        )}

        {a.status === "pending" && !approved &&
          (deciding ? (
            <div className="border-line bg-paper/50 flex flex-col gap-3 rounded-lg border p-4">
              <p className="text-ink text-sm font-medium">{t(deciding === "approve" ? "approveExplain" : "rejectExplain")}</p>
              <Field label={t(deciding === "approve" ? "noteApprove" : "noteReject")} htmlFor="application-note">
                <textarea
                  id="application-note"
                  rows={2}
                  maxLength={500}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  className={cn(controlClass, "h-auto min-h-14 py-2")}
                />
              </Field>
              {error && (
                <p role="alert" className="text-danger text-sm">
                  {error}
                </p>
              )}
              <div className="flex justify-end gap-2">
                <Button variant="secondary" onClick={() => setDeciding(null)}>
                  {tc("cancel")}
                </Button>
                <Button
                  onClick={decide}
                  loading={approve.isPending || reject.isPending}
                  className={deciding === "reject" ? "bg-danger hover:bg-danger/90" : undefined}
                >
                  {deciding === "approve" ? <Check className="size-4" aria-hidden /> : <X className="size-4" aria-hidden />}
                  {t(deciding === "approve" ? "confirmApprove" : "confirmReject")}
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex justify-end gap-2">
              <Button variant="secondary" className="text-danger hover:bg-danger-soft" onClick={() => setDeciding("reject")}>
                <X className="size-4" aria-hidden />
                {t("reject")}
              </Button>
              <Button onClick={() => setDeciding("approve")}>
                <Check className="size-4" aria-hidden />
                {t("approve")}
              </Button>
            </div>
          ))}
      </div>
    </Dialog>
  );
}
