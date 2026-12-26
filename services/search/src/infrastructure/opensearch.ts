import type { SearchIndex } from "../application/ports.ts";

export function openSearch(url: string): SearchIndex {
  async function request(path: string, method: string, body: unknown) {
    const res = await fetch(url + path, {
      method, headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) throw new Error(`OpenSearch ${res.status}`);
    return res.json() as Promise<any>;
  }
  return {
    async index(p) { await request(`/products/_doc/${p.id}`, "PUT", p); },
    async remove(id) {
      const res = await fetch(`${url}/products/_doc/${id}`, { method: "DELETE", signal: AbortSignal.timeout(5000) });
      if (!res.ok && res.status !== 404) throw new Error(`OpenSearch ${res.status}`);
    },
    async search(q) {
      const r = await request("/products/_search", "POST", {
        size: 30, query: { multi_match: { query: q, fields: ["name^3", "description"], fuzziness: "AUTO" } },
      });
      return r.hits.hits.map((h: any) => h._source);
    },
  };
}
