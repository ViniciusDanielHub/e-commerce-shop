import type { EventMap, EventType } from "@shop/contracts";
import type { Product, ProductData, Variant, VariantInput } from "../domain/product.ts";

export type ProductWithVariants = Product & { variants: Variant[] };
export type Storage = { name: "cloudinary" | "r2" | "s3"; upload(key: string, body: Buffer, type: string): Promise<string> };

export interface CatalogTx {
  insertProduct(id: string, data: ProductData): Promise<void>;
  /** `false` se o produto não existe ou foi removido. */
  updateProduct(id: string, data: ProductData): Promise<boolean>;
  /** `false` se a variação pertence a outro produto. */
  upsertVariant(productId: string, variantId: string, data: Omit<VariantInput, "id">): Promise<boolean>;
  removeVariantsExcept(productId: string, kept: string[]): Promise<void>;
  /** Exclusão lógica; libera o slug. `false` se já estava removido. */
  removeProduct(id: string): Promise<boolean>;
  setImage(id: string, imageUrl: string): Promise<void>;
  emit<K extends EventType>(type: K, data: EventMap[K]): Promise<void>;
}

export interface CatalogRepository {
  transaction<T>(work: (tx: CatalogTx) => Promise<T>): Promise<T>;
  search(q: string): Promise<ProductWithVariants[]>;
  findBySlug(slug: string): Promise<ProductWithVariants | undefined>;
  findById(id: string): Promise<ProductWithVariants | undefined>;
  exists(id: string): Promise<boolean>;
  activeVariants(ids: string[]): Promise<Variant[]>;
}
