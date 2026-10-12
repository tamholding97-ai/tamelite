"use client";

import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { Spinner } from "@/components/ui/spinner";
import { Card3D } from "@/features/card-design/components/card-3d";
import { CARD_HEIGHT, CARD_ROUNDED, CARD_WIDTH, CardFace, DEFAULT_LAYOUT } from "@/features/card-design/components/card-preview";
import { useMemberCard } from "../hooks/use-members";
import { useMemberQr } from "../hooks/use-member-qr";

/**
 * The member's card in 3D, as the app shows it: their own photo on a side when they put one (framed as
 * they cropped it), else the card type's artwork; their name, card number and expiry on the front and
 * their real QR on the back, placed as set in Card Design.
 */
export function MemberCard3D({ memberId }) {
  const t = useTranslations("members.card3d");
  const card = useMemberCard(memberId);
  const qr = useMemberQr(memberId);

  if (card.isPending)
    return (
      <div className={`bg-paper grid w-full place-items-center ${CARD_ROUNDED}`} style={{ aspectRatio: `${CARD_WIDTH} / ${CARD_HEIGHT}` }}>
        <Spinner label={t("loading")} />
      </div>
    );
  if (card.isError) return <p className="text-muted text-[13px]">{t("loadFailed")}</p>;

  const c = card.data;
  const layout = c.template?.layout ?? DEFAULT_LAYOUT;
  const sample = { name: c.holderName, number: c.cardNumber, expiry: c.validThru, qr: qr.data?.qr ?? null };
  const color = c.cardColor ?? "#11718C";
  const fill = `linear-gradient(135deg, ${color} 0%, ${color}cc 45%, #0b1b22 100%)`;
  const face = (side) => {
    const own = c.photos[side];
    return (
      <CardFace
        side={side}
        image={c.artwork[side]}
        photo={own ? { url: own.url, crop: own.crop } : null}
        overlay={c.overlays?.[side] ?? null}
        layout={layout}
        sample={sample}
        background={fill}
        className="relative h-full w-full overflow-hidden"
      />
    );
  };

  return (
    <div className="flex flex-col gap-2">
      <Card3D label={t("label", { name: c.holderName })} flipLabel={t("flip")} hint={t("hint")} front={face("front")} back={face("back")} />
      <div className="flex flex-wrap justify-center gap-1.5">
        <Badge tone={c.photos.front ? "brand" : "neutral"}>{c.photos.front ? t("frontOwn") : t("frontDefault")}</Badge>
        <Badge tone={c.photos.back ? "brand" : "neutral"}>{c.photos.back ? t("backOwn") : t("backDefault")}</Badge>
      </div>
    </div>
  );
}
