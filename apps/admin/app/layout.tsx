import { Suspense, type ReactNode } from "react";
import { NextIntlClientProvider } from "next-intl";
import { getLocale, getTranslations } from "next-intl/server";
import { Providers } from "./providers";
import "./globals.css";

export async function generateMetadata() {
  return { title: (await getTranslations("admin"))("title") };
}

export default async function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang={await getLocale()}>
      <body>
        <NextIntlClientProvider>
          <main className="mx-auto max-w-4xl space-y-4 p-4"><Providers><Suspense>{children}</Suspense></Providers></main>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
