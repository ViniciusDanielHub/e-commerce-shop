import type { Product } from "../domain/product.ts";

export type ProductSource = () => Promise<Product[]>;
export interface SearchIndex {
  index(product: Product): Promise<void>;
  /** Remover o que não existe não é erro. */
  remove(id: string): Promise<void>;
  search(q: string): Promise<Product[]>;
}
