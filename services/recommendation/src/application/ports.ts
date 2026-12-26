import type { CatalogProduct, Recommendation } from "../domain/product.ts";

export interface CatalogSource {
  all(): Promise<CatalogProduct[]>;
  /** `undefined` se o produto não existe mais. */
  one(id: string): Promise<CatalogProduct | undefined>;
}

export interface ProductIndex {
  save(product: CatalogProduct, embedding: number[]): Promise<void>;
  remove(productId: string): Promise<void>;
}

export interface PurchaseLog {
  created(orderId: string, variantIds: string[]): Promise<void>;
  setPaid(orderId: string, paid: boolean): Promise<void>;
}

export interface Recommender {
  related(productId: string, limit: number): Promise<Recommendation[]>;
}
