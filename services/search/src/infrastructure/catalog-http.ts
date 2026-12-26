import type { ProductSource } from "../application/ports.ts";
import type { Product } from "../domain/product.ts";

export const catalogProducts = (baseUrl: string, internalToken: string): ProductSource => async () => {
  const res = await fetch(`${baseUrl}/products`, { headers: { "x-internal-token": internalToken }, signal: AbortSignal.timeout(5000) });
  if (!res.ok) throw new Error(`catálogo ${res.status}`);
  return (await res.json()) as Product[];
};
