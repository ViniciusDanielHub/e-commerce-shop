import Link from "next/link";
import type { ReactNode } from "react";
import { Providers } from "./providers";
import "./globals.css";

export const metadata = { title: "Loja" };

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="pt-BR">
      <body>
        <nav className="mx-auto flex max-w-4xl gap-4 p-4">
          <Link href="/" className="mr-auto font-bold">Loja</Link>
          <Link href="/carrinho">Carrinho</Link>
          <Link href="/entrar">Entrar</Link>
        </nav>
        <main className="mx-auto max-w-4xl p-4"><Providers>{children}</Providers></main>
      </body>
    </html>
  );
}
