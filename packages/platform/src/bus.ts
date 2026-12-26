import { sql } from "drizzle-orm";
import { Kafka, logLevel } from "kafkajs";
import { TOPIC, type Event, type EventMap, type EventType } from "@shop/contracts";
import type { Db, Tx } from "./db.ts";
import { meter, withTraceparent } from "./trace.ts";

export interface Bus {
  publish(key: string, event: Event): Promise<void>;
  subscribe(group: string, handler: (e: Event) => Promise<void>): Promise<void>;
}

/** Barramento em memória, compartilhado: só para testes e para `scripts/all-in-one.ts`. */
const local: ((e: Event) => Promise<void>)[] = [];
let chain = Promise.resolve();
const memoryBus: Bus = {
  async publish(_key, event) {
    chain = chain.then(async () => { for (const h of local) await h(event).catch((e) => console.error(e)); });
  },
  async subscribe(_group, handler) { local.push(handler); },
};

export async function kafkaBus(brokers: string): Promise<Bus> {
  if (brokers === "memory") {
    if (process.env.NODE_ENV === "production") throw new Error("barramento em memória não serve para produção");
    return memoryBus;
  }
  const kafka = new Kafka({ brokers: brokers.split(","), logLevel: logLevel.WARN });
  const admin = kafka.admin();
  await admin.connect();
  await admin.createTopics({ topics: [{ topic: TOPIC, numPartitions: 6 }] });
  await admin.disconnect();
  const producer = kafka.producer({ idempotent: true, maxInFlightRequests: 1 });
  await producer.connect();
  return {
    async publish(key, event) {
      await producer.send({ topic: TOPIC, messages: [{ key, value: JSON.stringify(event) }] });
    },
    async subscribe(groupId, handler) {
      const consumer = kafka.consumer({ groupId });
      await consumer.connect();
      await consumer.subscribe({ topic: TOPIC, fromBeginning: true });
      await consumer.run({ eachMessage: async ({ message }) => handler(JSON.parse(message.value!.toString())) });
    },
  };
}

export type Handlers = { [K in EventType]?: (tx: Tx, data: EventMap[K]) => Promise<void> };

/**
 * Inbox: cada evento tem efeito uma única vez, mesmo se for entregue de novo.
 * Depois de `attempts` falhas o evento vai para `dead_letters`, para não travar a fila.
 * Use attempts = Infinity quando desistir for perigoso (cobrança).
 */
export function consume(bus: Bus, group: string, db: Db, handlers: Handlers, attempts = 5) {
  return bus.subscribe(group, async (event) => {
    const handler = handlers[event.type] as ((tx: Tx, d: unknown) => Promise<void>) | undefined;
    if (!handler) return;
    for (let n = 1; ; n++) {
      try {
        return await db.transaction(async (tx) => {
          const r = await tx.execute(sql`INSERT INTO inbox VALUES (${event.id}) ON CONFLICT DO NOTHING`);
          if (r.rowCount) await handler(tx, event.data);
        });
      } catch (e) {
        if (attempts === Infinity) throw e; // o Kafka reentrega
        if (n >= attempts) {
          console.error("dead letter", event.type, event.id, e);
          await db.execute(sql`INSERT INTO dead_letters (event_id, event, error)
            VALUES (${event.id}, ${JSON.stringify(event)}::jsonb, ${String(e)}) ON CONFLICT DO NOTHING`);
          return;
        }
        await new Promise((ok) => setTimeout(ok, 200 * n));
      }
    }
  });
}

/** Publica o que está pendente no outbox. O lock garante um publicador por vez (preserva a ordem). */
export async function flushOutbox(db: Db, bus: Bus): Promise<number> {
  return db.transaction(async (tx) => {
    const lock = await tx.execute(sql`SELECT pg_try_advisory_xact_lock(2) AS ok`);
    if (!lock.rows[0]!.ok) return 0;
    const { rows } = await tx.execute(sql`SELECT seq, id, type, key, data, traceparent FROM outbox
      WHERE published_at IS NULL ORDER BY seq LIMIT 100`);
    for (const r of rows as any[]) {
      await withTraceparent(r.traceparent, () => bus.publish(r.key, { id: r.id, type: r.type, data: r.data }));
      meter().createCounter("shop.events.published", { description: "eventos de domínio publicados" }).add(1, { type: r.type });
      await tx.execute(sql`UPDATE outbox SET published_at = now(), data = data - 'paymentToken' - 'card' WHERE seq = ${r.seq}`);
    }
    return rows.length;
  });
}

export function startRelay(db: Db, bus: Bus, everyMs = 500) {
  const tick = () => flushOutbox(db, bus).catch((e) => console.error("outbox", e)).finally(() => setTimeout(tick, everyMs));
  tick();
}
