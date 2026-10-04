import { getTranslations, setRequestLocale } from "next-intl/server";
import { RequirePermission } from "@/features/auth/components/require-permission";
import { RedemptionRulesView } from "@/features/redemption-rules/components/redemption-rules-view";

export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "nav.items" });
  return { title: t("redemptionRules") };
}

export default async function Page({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return (
    <RequirePermission permission="redemptionRules.manage">
      <RedemptionRulesView />
    </RequirePermission>
  );
}
