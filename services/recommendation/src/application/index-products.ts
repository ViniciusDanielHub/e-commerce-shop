import { embed } from "../domain/embedding.ts";
import type { CatalogProduct } from "../domain/product.ts";
import type { CatalogSource, ProductIndex } from "./ports.ts";

const save = (index: ProductIndex, p: CatalogProduct) => index.save(p, embed(p.name, p.description));

export async function refreshProduct(source: CatalogSource, index: ProductIndex, id: string) {
  const p = await source.one(id);
  if (p) await save(index, p);
  else await index.remove(id);
}

/** Carga inicial: produtos anteriores a este serviço (e os do seed) não geraram eventos. */
export async function backfill(source: CatalogSource, index: ProductIndex) {
  for (const p of await source.all()) await save(index, p);
}
