import { getTranslations, setRequestLocale } from "next-intl/server";
import { RequirePermission } from "@/features/auth/components/require-permission";
import { LocationDetailView } from "@/features/locations/components/location-detail-view";

export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "nav.items" });
  return { title: t("popularLocations") };
}

export default async function Page({ params }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  return (
    <RequirePermission permission="locations.manage">
      <LocationDetailView id={id} />
    </RequirePermission>
  );
}
