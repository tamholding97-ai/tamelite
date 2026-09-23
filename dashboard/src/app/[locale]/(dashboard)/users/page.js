import { getTranslations, setRequestLocale } from "next-intl/server";
import { ComingSoon } from "@/components/layout/coming-soon";

export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "nav.items" });
  return { title: t("users") };
}

// App members (Mobile API users). Dashboard admins live under /admins.
export default async function Page({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <ComingSoon navKey="users" />;
}
