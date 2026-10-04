"use client";

import { useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { Copy, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { QrImage } from "@/components/ui/qr-image";
import { Spinner } from "@/components/ui/spinner";
import { useErrorMessage } from "@/hooks/use-error-message";
import { useMemberQr, useReplaceMemberQr } from "../hooks/use-member-qr";
import { formatCardNumber } from "@/lib/card-number";

/** The member's own QR (printed on their card, shown in the app); replace it when a card is lost. */
export function MemberQrDialog({ member, canManage, onClose }) {
  const t = useTranslations("members.qr");
  const tc = useTranslations("common");
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  const { data, isPending } = useMemberQr(member?.id);
  const replace = useReplaceMemberQr();
  const [replacing, setReplacing] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState(null);
  if (!member) return null;
  const submit = () => {
    if (reason.trim().length < 3) return setError(t("reasonRequired"));
    replace.mutate(
      { memberId: member.id, reason: reason.trim() },
      {
        onSuccess: () => {
          toast.success(t("replaced"));
          setReplacing(false);
          setReason("");
        },
        onError: (err) => setError(errorMessage(err)),
      },
    );
  };
  return (
    <Dialog open onClose={onClose} title={t("title")} description={`${member.name}${member.cardNumber ? ` · ${formatCardNumber(member.cardNumber)}` : ""}`} closeLabel={tc("close")}>
      {isPending || !data ? (
        <div className="grid h-48 place-items-center">
          <Spinner label={tc("loading")} />
        </div>
      ) : (
        <div className="flex flex-col items-center gap-3">
          <div className="flex items-start justify-center gap-4">
            {data.photo ? (
              // eslint-disable-next-line @next/next/no-img-element -- the member's uploaded photo from the media address
              <img src={data.photo} alt={t("photoLabel", { name: member.name })} className="h-[220px] w-[170px] rounded-lg object-cover" />
            ) : (
              <div className="bg-ink/5 text-muted grid h-[220px] w-[170px] place-items-center rounded-lg px-3 text-center text-[12px]">{t("noPhoto")}</div>
            )}
            {data.qr && <QrImage value={data.qr} label={t("imageLabel", { name: member.name })} />}
          </div>
          <div className="flex w-full items-center gap-2">
            <code className="bg-ink/5 text-ink min-w-0 flex-1 truncate rounded-md px-2 py-1.5 text-[12px]" dir="ltr">
              {data.qr}
            </code>
            <Button
              variant="ghost"
              size="icon"
              aria-label={t("copy")}
              onClick={() => navigator.clipboard?.writeText(data.qr).then(() => toast.success(t("copied")))}
            >
              <Copy className="size-4" />
            </Button>
          </div>
          <p className="text-muted w-full text-[13px]">
            {t("issued", { date: format.dateTime(new Date(data.issuedAt), { dateStyle: "medium" }) })} · {t("scans", { count: data.scans })}
          </p>
          <p className="text-muted w-full text-[13px]">{t("hint")}</p>
          {data.replaced.length > 0 && (
            <div className="w-full">
              <p className="text-ink text-[13px] font-medium">{t("history")}</p>
              <ul className="text-muted mt-1 flex flex-col gap-1 text-[12px]">
                {data.replaced.map((r) => (
                  <li key={r.issuedAt}>
                    {format.dateTime(new Date(r.issuedAt), { dateStyle: "medium" })} → {r.replacedAt ? format.dateTime(new Date(r.replacedAt), { dateStyle: "medium" }) : "—"}
                    {r.reason ? ` · ${r.reason}` : ""}
                    {r.replacedBy ? ` · ${r.replacedBy}` : ""}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {canManage &&
            (replacing ? (
              <div className="border-line w-full rounded-xl border p-3">
                <p className="text-ink text-sm">{t("replaceExplain")}</p>
                <Field label={t("reason")} htmlFor="qr-reason" className="mt-2">
                  <Input id="qr-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder={t("reasonPlaceholder")} />
                </Field>
                {error && (
                  <p role="alert" className="text-danger mt-2 text-sm">
                    {error}
                  </p>
                )}
                <div className="mt-3 flex justify-end gap-2">
                  <Button variant="secondary" onClick={() => setReplacing(false)}>
                    {tc("cancel")}
                  </Button>
                  <Button variant="danger" loading={replace.isPending} onClick={submit}>
                    {t("replaceConfirm")}
                  </Button>
                </div>
              </div>
            ) : (
              <Button variant="secondary" onClick={() => setReplacing(true)} className="self-end">
                <RefreshCw className="size-4" aria-hidden />
                {t("replace")}
              </Button>
            ))}
        </div>
      )}
    </Dialog>
  );
}
