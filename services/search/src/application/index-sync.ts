import type { ProductSource, SearchIndex } from "./ports.ts";

/** O índice é uma cópia descartável do catálogo: indexar de novo é sempre seguro. */
export function indexSync(source: ProductSource, index: SearchIndex) {
  const removed = new Set<string>();
  let dirty = true;
  const reindex = async () => { for (const p of await source()) await index.index(p); };
  const unindex = async (id: string) => { await index.remove(id); removed.delete(id); };
  return {
    productUpdated() { dirty = true; },
    productDeleted(id: string) { removed.add(id); },
    run() {
      for (const id of removed) unindex(id).catch((e) => console.error("remoção do índice", e.message));
      if (!dirty) return;
      dirty = false;
      reindex().catch((e) => { dirty = true; console.error("indexação", e.message); });
    },
  };
}
