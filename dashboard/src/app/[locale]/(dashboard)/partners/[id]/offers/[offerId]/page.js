import { getTranslations, setRequestLocale } from "next-intl/server";
import { RequirePermission } from "@/features/auth/components/require-permission";
import { OfferDetailView } from "@/features/offers/components/offer-detail-view";

export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "nav.items" });
  return { title: t("partners") };
}

// An offer, opened from its partner: the breadcrumbs lead back there
export default async function Page({ params }) {
  const { locale, id, offerId } = await params;
  setRequestLocale(locale);
  return (
    <RequirePermission permission="offers.manage">
      <OfferDetailView offerId={offerId} partnerId={id} />
    </RequirePermission>
  );
}
