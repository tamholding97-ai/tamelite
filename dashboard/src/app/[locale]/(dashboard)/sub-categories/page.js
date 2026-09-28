import { Suspense } from "react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { RequirePermission } from "@/features/auth/components/require-permission";
import { SubCategoriesView } from "@/features/categories/components/sub-categories-view";

export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "nav.items" });
  return { title: t("subCategories") };
}

export default async function Page({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return (
    <RequirePermission permission="members.view">
      {/* Reads ?main= from the address */}
      <Suspense>
        <SubCategoriesView />
      </Suspense>
    </RequirePermission>
  );
}
