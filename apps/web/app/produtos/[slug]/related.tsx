import Link from "next/link";
import { getFormatter, getTranslations } from "next-intl/server";
import { catalog } from "@/lib/api";

type Item = { id: string; slug: string; name: string; imageUrl: string | null; priceCents: number };

export async function Related({ productId }: { productId: string }) {
  // recomendação é opcional: se o serviço cair, a página do produto continua
  const items = await catalog<Item[]>(`/products/${productId}/recommendations`).catch(() => null);
  if (!items?.length) return null;
  const [t, format] = await Promise.all([getTranslations("product"), getFormatter()]);
  return (
    <section className="space-y-3">
      <h2 className="text-xl font-bold">{t("related")}</h2>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {items.map((i) => (
          <li key={i.id}>
            <Link href={`/produtos/${i.slug}`} className="block space-y-1 rounded-xl border p-3">
              {i.imageUrl && <img src={i.imageUrl} alt="" className="aspect-square w-full rounded-md object-cover" />}
              <span className="block font-medium">{i.name}</span>
              <span>{format.number(i.priceCents / 100, { style: "currency", currency: "BRL" })}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
