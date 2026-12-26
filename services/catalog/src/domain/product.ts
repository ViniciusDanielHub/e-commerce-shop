export type Product = { id: string; slug: string; name: string; description: string; imageUrl: string | null; deletedAt: Date | null };
export type Dimensions = { weightGrams: number; widthCm: number; heightCm: number; lengthCm: number };
export type Variant = Dimensions & { id: string; productId: string; name: string; priceCents: number; deletedAt: Date | null };
export type ProductData = Pick<Product, "slug" | "name" | "description">;
export type VariantInput = { id?: string; name: string; priceCents: number } & Partial<Dimensions>;
