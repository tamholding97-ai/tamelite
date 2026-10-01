import { getTranslations, setRequestLocale } from "next-intl/server";
import { RequirePermission } from "@/features/auth/components/require-permission";
import { PartnerApplicationsView } from "@/features/partner-applications/components/partner-applications-view";

export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "nav.items" });
  return { title: t("partnerApplications") };
}

export default async function Page({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return (
    <RequirePermission permission="partnerApplications.manage">
      <PartnerApplicationsView />
    </RequirePermission>
  );
}
