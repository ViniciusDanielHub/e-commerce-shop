export type CatalogProduct = {
  id: string; slug: string; name: string; description: string; imageUrl: string | null;
  variants: { id: string; priceCents: number }[];
};
export type Recommendation = { id: string; slug: string; name: string; imageUrl: string | null; priceCents: number };
