import { getTranslations, setRequestLocale } from "next-intl/server";
import { BrandMark } from "@/components/layout/brand-mark";
import { LanguageSwitcher } from "@/components/layout/language-switcher";
import { GuestOnly } from "@/features/auth/components/auth-guard";
import { LoginForm } from "@/features/auth/components/login-form";

export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "auth" });
  return { title: t("signIn") };
}

export default async function LoginPage({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("auth");

  return (
    <GuestOnly>
      <div className="grid min-h-dvh lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        {/* Brand side */}
        <aside className="relative hidden overflow-hidden bg-linear-to-b from-sidebar-from to-sidebar-to p-12 text-white lg:flex lg:flex-col">
          <BrandMark inverted />
          <div className="mt-auto max-w-md">
            <p className="text-[34px] font-extrabold leading-tight tracking-tight">{t("brandLine")}</p>
            <p className="mt-4 text-white/60">{t("brandSub")}</p>
          </div>
          <svg className="pointer-events-none absolute -end-24 -top-24 size-96 text-gold/15" viewBox="0 0 200 200" aria-hidden>
            <circle cx="100" cy="100" r="98" fill="none" stroke="currentColor" strokeWidth="1" />
            <circle cx="100" cy="100" r="70" fill="none" stroke="currentColor" strokeWidth="1" />
            <circle cx="100" cy="100" r="42" fill="none" stroke="currentColor" strokeWidth="1" />
          </svg>
        </aside>

        {/* Form side */}
        <main className="flex flex-col px-6 py-6 sm:px-10">
          <div className="flex items-center justify-between">
            <BrandMark className="lg:invisible" />
            <LanguageSwitcher />
          </div>
          <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-12">
            <h1 className="text-2xl font-extrabold">{t("title")}</h1>
            <p className="mb-8 mt-1 text-sm text-muted">{t("subtitle")}</p>
            <LoginForm />
          </div>
        </main>
      </div>
    </GuestOnly>
  );
}
