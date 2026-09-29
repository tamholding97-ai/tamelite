import { Suspense } from "react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { RequirePermission } from "@/features/auth/components/require-permission";
import { OffersView } from "@/features/offers/components/offers-view";

export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "nav.items" });
  return { title: t("offers") };
}

export default async function Page({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return (
    <RequirePermission permission="offers.manage">
      {/* Reads ?partner= / ?category= from the address */}
      <Suspense>
        <OffersView />
      </Suspense>
    </RequirePermission>
  );
}
