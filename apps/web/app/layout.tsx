import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { NextIntlClientProvider } from "next-intl";
import { getLocale, getTranslations } from "next-intl/server";
import { Button } from "@shop/ui/components/button";
import { LocaleSwitcher } from "@shop/ui/components/locale-switcher";
import { Providers } from "./providers";
import "./globals.css";

export async function generateMetadata() {
  return { title: (await getTranslations("nav"))("store") };
}

export default async function Layout({ children }: { children: ReactNode }) {
  const t = await getTranslations("nav");
  return (
    <html lang={await getLocale()}>
      <body>
        <NextIntlClientProvider>
          <nav className="mx-auto flex max-w-4xl items-center gap-2 p-4">
            <Link href="/" className="mr-auto text-lg font-bold">{t("store")}</Link>
            <Button asChild variant="ghost"><Link href="/carrinho">{t("cart")}</Link></Button>
            <Button asChild variant="ghost"><Link href="/entrar">{t("signIn")}</Link></Button>
            <LocaleSwitcher label={t("language")} />
          </nav>
          <main className="mx-auto max-w-4xl p-4"><Providers><Suspense>{children}</Suspense></Providers></main>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
