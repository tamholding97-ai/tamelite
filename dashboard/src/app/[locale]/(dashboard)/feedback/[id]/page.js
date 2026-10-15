import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { FEATURES, FEEDBACK_NAV_KEY } from "@/lib/features";
import { RequirePermission } from "@/features/auth/components/require-permission";
import { TicketView } from "@/features/feedback/components/ticket-view";

export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "nav.items" });
  return { title: t(FEEDBACK_NAV_KEY) };
}

export default async function Page({ params }) {
  const { locale, id } = await params;
  // Support tickets switched off: no ticket pages
  if (!FEATURES.supportTickets) notFound();
  setRequestLocale(locale);
  return (
    <RequirePermission permission="feedback.manage">
      <TicketView id={id} />
    </RequirePermission>
  );
}
