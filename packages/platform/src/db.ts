import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import pg from "pg";
import type { EventMap, EventType } from "@shop/contracts";
import { currentTraceparent, meter } from "./trace.ts";

export type Db = NodePgDatabase & { $client: pg.Pool };
export type Tx = Parameters<Parameters<NodePgDatabase["transaction"]>[0]>[0];

const BASE = `
CREATE TABLE IF NOT EXISTS outbox (seq bigserial PRIMARY KEY, id uuid NOT NULL, type text NOT NULL,
  key text NOT NULL, data jsonb NOT NULL, published_at timestamptz);
ALTER TABLE outbox ADD COLUMN IF NOT EXISTS traceparent text;
ALTER TABLE outbox ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();
CREATE INDEX IF NOT EXISTS outbox_pending ON outbox (seq) WHERE published_at IS NULL;
CREATE TABLE IF NOT EXISTS inbox (event_id uuid PRIMARY KEY);
CREATE TABLE IF NOT EXISTS dead_letters (event_id uuid PRIMARY KEY, event jsonb NOT NULL, error text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now());
`;

/** Sem o `on("error")`, uma conexão ociosa derrubada (PgBouncer ou banco reiniciando) encerra o processo. */
export function newPool(url: string) {
  const pool = new pg.Pool({ connectionString: url });
  pool.on("error", (e) => console.error("conexão ociosa com o banco perdida", e.message));
  return pool;
}

/** Cria o pool e aplica o esquema do serviço (protegido por lock, seguro com várias réplicas). */
export async function openDb(url: string, schema: string): Promise<Db> {
  const pool = newPool(url);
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
  observeQueues(pool);
  return drizzle(pool);
}

/** Métricas do outbox e das dead letters (base dos alertas). */
function observeQueues(pool: pg.Pool) {
  const pending = meter().createObservableGauge("shop.outbox.pending", { description: "eventos ainda não publicados" });
  const age = meter().createObservableGauge("shop.outbox.oldest_age", { unit: "s", description: "idade do evento pendente mais antigo" });
  const dead = meter().createObservableGauge("shop.dead_letters", { description: "eventos que desistimos de processar" });
  meter().addBatchObservableCallback(async (result) => {
    try {
      const { rows } = await pool.query(`SELECT
        (SELECT count(*) FROM outbox WHERE published_at IS NULL)::int AS pending,
        (SELECT coalesce(extract(epoch FROM now() - min(created_at)), 0) FROM outbox WHERE published_at IS NULL)::float AS age,
        (SELECT count(*) FROM dead_letters)::int AS dead`);
      result.observe(pending, rows[0].pending);
      result.observe(age, rows[0].age);
      result.observe(dead, rows[0].dead);
    } catch {
      // banco indisponível ou encerrando: fica sem amostra neste intervalo
    }
  }, [pending, age, dead]);
}

/** Outbox: chame dentro da MESMA transação que altera os dados. */
export async function emit<K extends EventType>(tx: Tx, type: K, data: EventMap[K]) {
  await tx.execute(sql`INSERT INTO outbox (id, type, key, data, traceparent)
    VALUES (${randomUUID()}, ${type}, ${"orderId" in data ? data.orderId : data.productId}, ${JSON.stringify(data)}::jsonb, ${currentTraceparent()})`);
}
