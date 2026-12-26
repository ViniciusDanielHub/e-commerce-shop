import Link from "next/link";
import { catalog, money, type Product } from "@/lib/api";

export const dynamic = "force-dynamic";

export default async function Home() {
  const products = (await catalog<Product[]>("/products")) ?? [];
  return (
    <ul className="grid gap-4 sm:grid-cols-3">
      {products.map((p) => (
        <li key={p.id} className="rounded-xl border border-stone-200 bg-white p-4">
          <Link href={`/produtos/${p.slug}`}>
            <h2 className="font-semibold">{p.name}</h2>
            <p>{money(Math.min(...p.variants.map((v) => v.priceCents)))}</p>
          </Link>
        </li>
      ))}
    </ul>
  );
}
