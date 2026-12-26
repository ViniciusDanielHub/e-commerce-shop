import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import pg from "pg";
import type { EventMap, EventType } from "@shop/contracts";

export type Db = NodePgDatabase & { $client: pg.Pool };
export type Tx = Parameters<Parameters<NodePgDatabase["transaction"]>[0]>[0];

const BASE = `
CREATE TABLE IF NOT EXISTS outbox (seq bigserial PRIMARY KEY, id uuid NOT NULL, type text NOT NULL,
  key text NOT NULL, data jsonb NOT NULL, published_at timestamptz);
CREATE INDEX IF NOT EXISTS outbox_pending ON outbox (seq) WHERE published_at IS NULL;
CREATE TABLE IF NOT EXISTS inbox (event_id uuid PRIMARY KEY);
CREATE TABLE IF NOT EXISTS dead_letters (event_id uuid PRIMARY KEY, event jsonb NOT NULL, error text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now());
`;

/** Cria o pool e aplica o esquema do serviço (protegido por lock, seguro com várias réplicas). */
export async function openDb(url: string, schema: string): Promise<Db> {
  const pool = new pg.Pool({ connectionString: url });
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    await c.query("SELECT pg_advisory_xact_lock(1)");
    await c.query(BASE + schema);
    await c.query("COMMIT");
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    c.release();
  }
  return drizzle(pool);
}

/** Outbox: chame dentro da MESMA transação que altera os dados. */
export async function emit<K extends EventType>(tx: Tx, type: K, data: EventMap[K]) {
  await tx.execute(sql`INSERT INTO outbox (id, type, key, data)
    VALUES (${randomUUID()}, ${type}, ${"orderId" in data ? data.orderId : data.productId}, ${JSON.stringify(data)}::jsonb)`);
}
