import { getTranslations, setRequestLocale } from "next-intl/server";
import { RequirePermission } from "@/features/auth/components/require-permission";
import { OfferDetailView } from "@/features/offers/components/offer-detail-view";

export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "nav.items" });
  return { title: t("offers") };
}

// An offer, opened from Offers
export default async function Page({ params }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  return (
    <RequirePermission permission="offers.manage">
      <OfferDetailView offerId={id} />
    </RequirePermission>
  );
}
