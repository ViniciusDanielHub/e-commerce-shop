import { sql } from "drizzle-orm";
import { Kafka, logLevel } from "kafkajs";
import { TOPIC, type Event, type EventMap, type EventType } from "@shop/contracts";
import type { Db, Tx } from "./db.ts";

export interface Bus {
  publish(key: string, event: Event): Promise<void>;
  subscribe(group: string, handler: (e: Event) => Promise<void>): Promise<void>;
}

export async function kafkaBus(brokers: string): Promise<Bus> {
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

/** Inbox: cada evento tem efeito uma única vez, mesmo se for entregue de novo. */
export function consume(bus: Bus, group: string, db: Db, handlers: Handlers) {
  return bus.subscribe(group, async (event) => {
    const handler = handlers[event.type] as ((tx: Tx, d: unknown) => Promise<void>) | undefined;
    if (!handler) return;
    await db.transaction(async (tx) => {
      const r = await tx.execute(sql`INSERT INTO inbox VALUES (${event.id}) ON CONFLICT DO NOTHING`);
      if (r.rowCount) await handler(tx, event.data);
    });
  });
}

/** Publica o que está pendente no outbox. O lock garante um publicador por vez (preserva a ordem). */
export async function flushOutbox(db: Db, bus: Bus): Promise<number> {
  return db.transaction(async (tx) => {
    const lock = await tx.execute(sql`SELECT pg_try_advisory_xact_lock(2) AS ok`);
    if (!lock.rows[0]!.ok) return 0;
    const { rows } = await tx.execute(sql`SELECT seq, id, type, key, data FROM outbox
      WHERE published_at IS NULL ORDER BY seq LIMIT 100`);
    for (const r of rows as any[]) {
      await bus.publish(r.key, { id: r.id, type: r.type, data: r.data });
      await tx.execute(sql`UPDATE outbox SET published_at = now() WHERE seq = ${r.seq}`);
    }
    return rows.length;
  });
}

export function startRelay(db: Db, bus: Bus, everyMs = 500) {
  const tick = () => flushOutbox(db, bus).catch((e) => console.error("outbox", e)).finally(() => setTimeout(tick, everyMs));
  tick();
}
