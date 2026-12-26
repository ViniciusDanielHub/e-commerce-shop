import { notFound } from "next/navigation";
import { catalog, type Product } from "@/lib/api";
import { Buy } from "./buy";
import { Related } from "./related";

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const p = await catalog<Product>(`/products/${encodeURIComponent((await params).slug)}`);
  if (!p) notFound();
  return (
    <article className="space-y-4">
      {p.imageUrl && <img src={p.imageUrl} alt={p.name} className="aspect-square w-full max-w-md rounded-xl object-cover" />}
      <h1 className="text-2xl font-bold">{p.name}</h1>
      <p>{p.description}</p>
      <Buy variants={p.variants} />
      <Related productId={p.id} />
    </article>
  );
}
