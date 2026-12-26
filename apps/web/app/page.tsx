import Link from "next/link";
import { getFormatter, getTranslations } from "next-intl/server";
import { createLoader, parseAsString, type SearchParams } from "nuqs/server";
import { Card, CardContent, CardHeader, CardTitle } from "@shop/ui/components/card";
import { catalog, type Product } from "@/lib/api";
import { Search } from "./search";

export const dynamic = "force-dynamic";
const loadParams = createLoader({ q: parseAsString.withDefault("") });

export default async function Home({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const q = (await loadParams(searchParams)).q.slice(0, 100);
  const t = await getTranslations("home");
  const format = await getFormatter();
  // busca no OpenSearch; se estiver fora do ar, filtra pelo nome no catálogo
  const products = q
    ? await catalog<Product[]>(`/search?q=${encodeURIComponent(q)}`).catch(() => catalog<Product[]>(`/products?q=${encodeURIComponent(q)}`))
    : await catalog<Product[]>("/products");
  return (
    <div className="space-y-4">
      <Search />
      {!products?.length && <p className="text-muted-foreground">{t("empty")}</p>}
      <ul className="grid gap-4 sm:grid-cols-3">
        {(products ?? []).map((p) => (
          <li key={p.id}>
            <Link href={`/produtos/${p.slug}`}>
              <Card className="h-full pt-0">
                {p.imageUrl
                  ? <img src={p.imageUrl} alt={p.name} loading="lazy" className="aspect-square w-full object-cover" />
                  : <div className="bg-accent aspect-square w-full" />}
                <CardHeader><CardTitle>{p.name}</CardTitle></CardHeader>
                <CardContent>{format.number(Math.min(...p.variants.map((v) => v.priceCents)) / 100, { style: "currency", currency: "BRL" })}</CardContent>
              </Card>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
