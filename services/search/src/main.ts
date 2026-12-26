import "reflect-metadata";
import { Controller, Get, Module, Query, ServiceUnavailableException } from "@nestjs/common";
import { TOPIC } from "@shop/contracts";
import { env, kafkaBus, serve } from "@shop/platform";

const os = env("OPENSEARCH_URL", "http://localhost:9200");
type Product = { id: string; name: string; description: string };

async function request(path: string, method: string, body: unknown) {
  const res = await fetch(os + path, {
    method, headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) throw new Error(`OpenSearch ${res.status}`);
  return res.json() as Promise<any>;
}

/** O índice é uma cópia descartável do catálogo: indexar de novo é sempre seguro. */
async function reindex() {
  const res = await fetch(`${env("CATALOG_URL", "http://localhost:4002")}/products`, {
    headers: { "x-internal-token": env("INTERNAL_TOKEN", "dev-internal-token") }, signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) throw new Error(`catálogo ${res.status}`);
  for (const p of (await res.json()) as Product[]) await request(`/products/_doc/${p.id}`, "PUT", p);
}
const removed = new Set<string>();
async function unindex(id: string) {
  const res = await fetch(`${os}/products/_doc/${id}`, { method: "DELETE", signal: AbortSignal.timeout(5000) });
  if (!res.ok && res.status !== 404) throw new Error(`OpenSearch ${res.status}`);
  removed.delete(id);
}
let dirty = true;
const sync = () => {
  for (const id of removed) unindex(id).catch((e) => console.error("remoção do índice", e.message));
  if (!dirty) return;
  dirty = false;
  reindex().catch((e) => { dirty = true; console.error("indexação", e.message); });
};

@Controller("search")
class Search {
  @Get()
  async search(@Query("q") q = "") {
    try {
      const r = await request("/products/_search", "POST", {
        size: 30, query: { multi_match: { query: String(q).slice(0, 100), fields: ["name^3", "description"], fuzziness: "AUTO" } },
      });
      return r.hits.hits.map((h: any) => h._source);
    } catch {
      throw new ServiceUnavailableException("busca indisponível");
    }
  }
}

@Module({ controllers: [Search] })
class App {}

const bus = await kafkaBus(env("KAFKA_BROKERS", "localhost:9092"));
await bus.subscribe(`search.${TOPIC}`, async (e) => {
  if (e.type === "product.updated") dirty = true;
  if (e.type === "product.deleted") removed.add(e.data.productId);
});
setInterval(sync, 5000);
await serve(App, Number(process.env.PORT ?? 4009), { internal: true });
