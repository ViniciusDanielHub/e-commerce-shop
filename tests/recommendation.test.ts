import { randomUUID } from "node:crypto";
import pg from "pg";
import { beforeAll, describe, expect, it } from "vitest";
import { openDb, type Db } from "@shop/platform";
import { backfill, refreshProduct } from "../services/recommendation/src/application/index-products.ts";
import type { CatalogSource } from "../services/recommendation/src/application/ports.ts";
import type { CatalogProduct } from "../services/recommendation/src/domain/product.ts";
import { productIndex, purchaseLog, recommender, SCHEMA } from "../services/recommendation/src/infrastructure/repository.ts";

const ADMIN = process.env.TEST_DATABASE_URL ?? "postgres://shop:shop@localhost:5432/postgres";
const product = (name: string): CatalogProduct =>
  ({ id: randomUUID(), slug: name, name, description: "", imageUrl: null, variants: [{ id: randomUUID(), priceCents: 100 }] });
const [blue, black, mug] = [product("Camiseta azul"), product("Camiseta preta"), product("Caneca de cerâmica")];
const source: CatalogSource = { all: async () => [blue, black, mug], one: async () => undefined };
let db: Db;

beforeAll(async () => {
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query("DROP DATABASE IF EXISTS test_recommendation WITH (FORCE)");
  await admin.query("CREATE DATABASE test_recommendation");
  await admin.end();
  const url = new URL(ADMIN);
  url.pathname = "/test_recommendation";
  db = await openDb(url.href, SCHEMA);
  await backfill(source, productIndex(db));
});

const names = async () => (await recommender(db).related(blue.id, 4)).map((r) => r.name);

describe("recomendação", () => {
  it("sem vendas, o texto parecido vem primeiro", async () => {
    expect(await names()).toEqual(["Camiseta preta", "Caneca de cerâmica"]);
  });

  it("comprado junto sobe; reembolso desfaz", async () => {
    const order = randomUUID();
    await db.transaction(async (tx) => {
      await purchaseLog(tx).created(order, [blue.variants[0]!.id, mug.variants[0]!.id]);
      await purchaseLog(tx).setPaid(order, true);
    });
    expect((await names())[0]).toBe("Caneca de cerâmica");
    await db.transaction((tx) => purchaseLog(tx).setPaid(order, false));
    expect((await names())[0]).toBe("Camiseta preta");
  });

  it("produto removido do catálogo sai das sugestões", async () => {
    await refreshProduct(source, productIndex(db), black.id);
    expect(await names()).toEqual(["Caneca de cerâmica"]);
  });
});
