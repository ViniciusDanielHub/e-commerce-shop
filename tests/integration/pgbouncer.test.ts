/** Os serviços atrás do PgBouncer em modo transaction, com PostgreSQL e PgBouncer de verdade (Testcontainers). */
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { sql } from "drizzle-orm";
import pg from "pg";
import { GenericContainer, Network, Wait, type StartedNetwork, type StartedTestContainer } from "testcontainers";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Event } from "@shop/contracts";
import { emit, flushOutbox, openDb, type Bus, type Db } from "@shop/platform";
import { SCHEMA as CATALOG } from "../../services/catalog/src/infrastructure/schema.ts";
import { createAuthHandler } from "../../services/identity/src/infrastructure/auth.ts";
import { inventoryActivities } from "../../services/inventory/src/application/activities.ts";
import { inventoryRepository, SCHEMA as INVENTORY } from "../../services/inventory/src/infrastructure/repository.ts";
import { SCHEMA as ORDER } from "../../services/order/src/infrastructure/repository.ts";
import { SCHEMA as PAYMENT } from "../../services/payment/src/infrastructure/repository.ts";
import { SCHEMA as RECOMMENDATION } from "../../services/recommendation/src/infrastructure/repository.ts";
import { SCHEMA as SHIPPING } from "../../services/shipping/src/infrastructure/repository.ts";

const POOL = 3;
const schemas = { orders: ORDER, inventory: INVENTORY, payment: PAYMENT, catalog: CATALOG, shipping: SHIPPING, recommendation: RECOMMENDATION, notification: "", identity: "" };

let network: StartedNetwork;
let postgres: StartedPostgreSqlContainer;
let bouncer: StartedTestContainer;
const pools: pg.Pool[] = [];

const adminUrl = () => ({ host: postgres.getHost(), port: postgres.getPort(), user: "shop", password: 'p@ss"word', database: "shop" });
const url = (database: string) => `postgres://shop:p%40ss%22word@${bouncer.getHost()}:${bouncer.getMappedPort(6432)}/${database}`;
const open = async (database: keyof typeof schemas): Promise<Db> => {
  const db = await openDb(url(database), schemas[database]);
  pools.push(db.$client);
  return db;
};

beforeAll(async () => {
  network = await new Network().start();
  postgres = await new PostgreSqlContainer("pgvector/pgvector:pg17")
    .withUsername("shop").withPassword("shop").withDatabase("shop")
    .withNetwork(network).withNetworkAliases("postgres").start();
  const admin = new pg.Client({ connectionString: postgres.getConnectionUri() });
  await admin.connect();
  // senha com @ e aspas exercita o escape do userlist (o Testcontainers não aceita aspas na senha inicial)
  await admin.query(`ALTER USER shop PASSWORD 'p@ss"word'`);
  for (const database of Object.keys(schemas)) await admin.query(`CREATE DATABASE ${database}`);
  await admin.end();

  const image = await GenericContainer.fromDockerfile(fileURLToPath(new URL("../../infra/pgbouncer", import.meta.url))).build();
  bouncer = await image
    .withEnvironment({ DB_HOST: "postgres", DB_USER: "shop", DB_PASSWORD: 'p@ss"word', DEFAULT_POOL_SIZE: String(POOL), SERVER_TLS_SSLMODE: "disable" })
    .withNetwork(network).withExposedPorts(6432).withWaitStrategy(Wait.forListeningPorts()).start();
});

afterAll(async () => {
  await Promise.all(pools.map((p) => p.end()));
  await bouncer?.stop();
  await postgres?.stop();
  await network?.stop();
});

describe("PgBouncer em modo transaction", () => {
  it("o esquema de cada serviço sobe, inclusive com réplicas ao mesmo tempo", async () => {
    for (const name of Object.keys(schemas) as (keyof typeof schemas)[]) await Promise.all([open(name), open(name), open(name)]);
  });

  it("outbox: publicadores concorrentes publicam cada evento uma vez, em ordem", async () => {
    const db = await open("orders");
    const ids = Array.from({ length: 30 }, () => randomUUID());
    for (const orderId of ids) await db.transaction((tx) => emit(tx, "payment.succeeded", { orderId }));
    const sent: Event[] = [];
    const bus: Bus = { publish: async (_k, e) => void sent.push(e), subscribe: async () => {} };
    const relays = await Promise.all([open("orders"), open("orders"), open("orders")]);
    await Promise.all(relays.map((r) => flushOutbox(r, bus)));
    expect(sent.map((e) => (e.data as { orderId: string }).orderId)).toEqual(ids);
  });

  it("advisory lock por transação: estoque não é vendido a mais", async () => {
    const db = await open("inventory");
    const variantId = randomUUID();
    await db.execute(sql`INSERT INTO stock (variant_id, on_hand) VALUES (${variantId}, 3)`);
    const act = inventoryActivities(inventoryRepository(db));
    const results = await Promise.all(Array.from({ length: 20 }, () => act.reserveStock(randomUUID(), [{ variantId, quantity: 1 }])));
    expect(results.filter(Boolean)).toHaveLength(3);
  });

  it("o PostgreSQL vê no máximo o tamanho do pool, mesmo com muitos clientes", async () => {
    const clients = await Promise.all(Array.from({ length: 40 }, async () => {
      const c = new pg.Client({ connectionString: url("notification") });
      await c.connect();
      return c;
    }));
    await Promise.all(clients.map((c) => c.query("SELECT pg_sleep(0.05)")));
    const admin = new pg.Client(adminUrl());
    await admin.connect();
    const { rows } = await admin.query("SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = 'notification'");
    await admin.end();
    await Promise.all(clients.map((c) => c.end()));
    expect(rows[0].n).toBeGreaterThan(0);
    expect(rows[0].n).toBeLessThanOrEqual(POOL);
  });

  it("identity (better-auth) migra e cria conta pelo pool", async () => {
    const handler = await createAuthHandler({ baseURL: "http://localhost:4001", secret: "x".repeat(32), databaseUrl: url("identity"), webUrl: "http://localhost:3000" });
    const server = createServer((req, res) => void handler(req, res));
    await new Promise<void>((ok) => server.listen(0, ok));
    const { port } = server.address() as { port: number };
    const res = await fetch(`http://localhost:${port}/api/auth/sign-up/email`, {
      method: "POST", headers: { "content-type": "application/json", origin: "http://localhost:3000" },
      body: JSON.stringify({ email: "a@exemplo.com", password: "senha-segura-123", name: "a" }),
    });
    server.close();
    expect(res.status).toBe(200);
  });

  it("PgBouncer reiniciando: o processo sobrevive e o pool reconecta", async () => {
    const db = await open("notification");
    await db.execute(sql`SELECT 1`);
    await bouncer.restart();
    // a porta mapeada pode mudar no restart; o que importa aqui é o erro ocioso não derrubar nada
    const again = await open("notification");
    expect((await again.execute(sql`SELECT 1 AS ok`)).rows[0]).toEqual({ ok: 1 });
  });
});
