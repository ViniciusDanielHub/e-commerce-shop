import Link from "next/link";
import { catalog, money, type Product } from "@/lib/api";

export const dynamic = "force-dynamic";

export default async function Home({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const q = ((await searchParams).q ?? "").slice(0, 100);
  // busca no OpenSearch; se estiver fora do ar, filtra pelo nome no catálogo
  const products = q
    ? await catalog<Product[]>(`/search?q=${encodeURIComponent(q)}`).catch(() => catalog<Product[]>(`/products?q=${encodeURIComponent(q)}`))
    : await catalog<Product[]>("/products");
  return (
    <div className="space-y-4">
    <form><input name="q" type="search" placeholder="Buscar produtos" defaultValue={q} aria-label="Buscar" /></form>
    <ul className="grid gap-4 sm:grid-cols-3">
      {(products ?? []).map((p) => (
        <li key={p.id} className="rounded-xl border border-stone-200 bg-white p-4">
          <Link href={`/produtos/${p.slug}`}>
            <h2 className="font-semibold">{p.name}</h2>
            <p>{money(Math.min(...p.variants.map((v) => v.priceCents)))}</p>
          </Link>
        </li>
      ))}
    </ul>
    </div>
  );
}
