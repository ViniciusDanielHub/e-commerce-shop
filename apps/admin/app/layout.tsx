import type { ReactNode } from "react";
import { Providers } from "./providers";
import "./globals.css";

export const metadata = { title: "Painel" };

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="pt-BR">
      <body><main className="mx-auto max-w-4xl space-y-8 p-4"><Providers>{children}</Providers></main></body>
    </html>
  );
}
