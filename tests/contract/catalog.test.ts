/** Contratos HTTP com o catálogo: cada consumidor usa o seu cliente real; depois o catálogo real é verificado. */
import { rmSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import type { CatalogRepository } from "../../services/catalog/src/application/ports.ts";
import { InternalProductsController, InternalVariantsController, ProductsController } from "../../services/catalog/src/presentation/http.ts";
import { catalogSource } from "../../services/recommendation/src/infrastructure/catalog-http.ts";
import { catalogProducts } from "../../services/search/src/infrastructure/catalog-http.ts";
import { catalogVariants } from "../../services/shipping/src/infrastructure/catalog-http.ts";
import { eachLike, integer, like, pact, pactFile, TOKEN, uuid, verify } from "./support.ts";

const PRODUCT = "10000000-0000-4000-8000-000000000001";
const VARIANT = "00000000-0000-4000-8000-000000000001";
const MISSING = "99999999-0000-4000-8000-000000000000";
const headers = { "x-internal-token": TOKEN };
const consumers = ["shipping", "search", "recommendation"];

const variant = { id: uuid(VARIANT), name: like("M"), priceCents: integer(5990) };
const product = { id: uuid(PRODUCT), slug: like("camiseta"), name: like("Camiseta"), description: like("Algodão"), variants: eachLike(variant) };

beforeAll(() => consumers.forEach((c) => rmSync(pactFile(c, "catalog"), { force: true })));

describe("consumidores do catálogo", () => {
  it("shipping: peso e medidas das variações", () =>
    pact("shipping", "catalog")
      .given("há um produto").uponReceiving("variações por id")
      .withRequest({ method: "GET", path: "/internal/variants", query: { ids: VARIANT }, headers })
      .willRespondWith({ status: 200, body: eachLike({ id: uuid(VARIANT), priceCents: integer(5990), weightGrams: integer(300),
        widthCm: integer(15), heightCm: integer(5), lengthCm: integer(20) }) })
      .executeTest(async (server) => {
        expect(await catalogVariants(server.url, TOKEN)([VARIANT])).toHaveLength(1);
      }));

  it("search: lista de produtos", () =>
    pact("search", "catalog")
      .given("há um produto").uponReceiving("todos os produtos")
      .withRequest({ method: "GET", path: "/products", headers })
      .willRespondWith({ status: 200, body: eachLike(product) })
      .executeTest(async (server) => {
        expect((await catalogProducts(server.url, TOKEN)())[0]).toMatchObject({ variants: [{ priceCents: 5990 }] });
      }));

  it("recommendation: um produto, ou 404 quando foi removido", async () => {
    await pact("recommendation", "catalog")
      .given("há um produto").uponReceiving("produto por id")
      .withRequest({ method: "GET", path: `/internal/products/${PRODUCT}`, headers })
      .willRespondWith({ status: 200, body: product })
      .executeTest(async (server) => {
        expect((await catalogSource(server.url, TOKEN).one(PRODUCT))?.id).toBe(PRODUCT);
      });
    await pact("recommendation", "catalog")
      .given("o produto não existe").uponReceiving("produto removido")
      .withRequest({ method: "GET", path: `/internal/products/${MISSING}`, headers })
      .willRespondWith({ status: 404 })
      .executeTest(async (server) => {
        expect(await catalogSource(server.url, TOKEN).one(MISSING)).toBeUndefined();
      });
  });
});

describe("provedor catálogo", () => {
  it("cumpre os contratos", async () => {
    const row = { id: VARIANT, productId: PRODUCT, name: "M", priceCents: 5990, weightGrams: 300, widthCm: 15, heightCm: 5, lengthCm: 20, deletedAt: null };
    const found = { id: PRODUCT, slug: "camiseta", name: "Camiseta", description: "Algodão", imageUrl: null, deletedAt: null, variants: [row] };
    let exists = true;
    const repo = {
      search: async () => (exists ? [found] : []),
      findById: async (id: string) => (exists && id === PRODUCT ? found : undefined),
      activeVariants: async (ids: string[]) => (exists ? [row].filter((v) => ids.includes(v.id)) : []),
    } as unknown as CatalogRepository;
    await verify("catalog", consumers, [ProductsController, InternalVariantsController, InternalProductsController], { repo, storage: null }, {
      "há um produto": async () => { exists = true; },
      "o produto não existe": async () => { exists = false; },
    });
  }, 30_000);
});
