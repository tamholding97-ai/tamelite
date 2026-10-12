"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { FileImage, FileText, FileCode2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { CARD_HEIGHT, CARD_ROUNDED, CARD_WIDTH, CardFace, DEFAULT_LAYOUT } from "@/features/card-design/components/card-preview";
import { useMemberCard } from "../hooks/use-members";
import { useMemberQr } from "../hooks/use-member-qr";
import { downloadMemberCard } from "../lib/card-file";

const FORMATS = [
  { key: "pdf", icon: FileText },
  { key: "png", icon: FileImage },
  { key: "svg", icon: FileCode2 },
];

/** The member's whole card (front above back) to download as PDF, PNG or SVG. `member`: { id, name } or null (closed). */
export function CardDownloadDialog({ member, onClose }) {
  const t = useTranslations("members.cardDownload");
  const tc = useTranslations("common");
  const card = useMemberCard(member?.id);
  const qr = useMemberQr(member?.id);
  const [busy, setBusy] = useState(null);
  if (!member) return null;

  const ready = card.data && !qr.isPending;
  const download = async (format) => {
    setBusy(format);
    try {
      await downloadMemberCard({ card: card.data, qrValue: qr.data?.qr ?? null, format });
    } catch (error) {
      console.error("Card download failed", error);
      toast.error(t("failed"));
    } finally {
      setBusy(null);
    }
  };

  const c = card.data;
  const face = (side) => {
    const own = c.photos[side];
    const color = c.cardColor ?? "#11718C";
    return (
      <CardFace
        side={side}
        image={c.artwork[side]}
        photo={own ? { url: own.url, crop: own.crop } : null}
        overlay={c.overlays?.[side] ?? null}
        layout={c.template?.layout ?? DEFAULT_LAYOUT}
        sample={{ name: c.holderName, number: c.cardNumber, expiry: c.validThru, qr: qr.data?.qr ?? null }}
        background={`linear-gradient(135deg, ${color} 0%, ${color}cc 45%, #0b1b22 100%)`}
        className={`relative w-full overflow-hidden ${CARD_ROUNDED}`}
      />
    );
  };

  return (
    <Dialog open onClose={onClose} title={t("title", { name: member.name })} description={t("description")} closeLabel={tc("close")}>
      {card.isError ? (
        <p className="text-danger text-[13px]">{t("loadFailed")}</p>
      ) : !ready ? (
        <div className="bg-paper grid w-full place-items-center rounded-xl" style={{ aspectRatio: `${CARD_WIDTH} / ${CARD_HEIGHT}` }}>
          <Spinner label={t("loading")} />
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="bg-paper/70 mx-auto flex w-full max-w-sm flex-col gap-3 rounded-xl p-4">
            {face("front")}
            {face("back")}
          </div>
          <div className="grid grid-cols-3 gap-2">
            {FORMATS.map(({ key, icon: Icon }) => (
              <Button key={key} onClick={() => download(key)} loading={busy === key} disabled={busy !== null && busy !== key}>
                <Icon className="size-4" aria-hidden />
                {t(`formats.${key}`)}
              </Button>
            ))}
          </div>
        </div>
      )}
    </Dialog>
  );
}
