import type { CatalogSource } from "../application/ports.ts";
import type { CatalogProduct } from "../domain/product.ts";

export function catalogSource(baseUrl: string, internalToken: string): CatalogSource {
  const get = (path: string) => fetch(baseUrl + path, { headers: { "x-internal-token": internalToken }, signal: AbortSignal.timeout(5000) });
  return {
    async all() {
      const res = await get("/products");
      if (!res.ok) throw new Error(`catálogo ${res.status}`);
      return (await res.json()) as CatalogProduct[];
    },
    async one(id) {
      const res = await get(`/internal/products/${id}`);
      if (res.status === 404) return undefined;
      if (!res.ok) throw new Error(`catálogo ${res.status}`);
      return (await res.json()) as CatalogProduct;
    },
  };
}
