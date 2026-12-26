import { createHash, randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { integer, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { emit, type Db, type Handlers, type Tx } from "@shop/platform";
import type { Card, Item } from "@shop/contracts";

export const SCHEMA = `
CREATE TABLE IF NOT EXISTS orders (id uuid PRIMARY KEY, user_id text NOT NULL, idempotency_key text NOT NULL,
  request_hash text NOT NULL, status text NOT NULL, items jsonb NOT NULL, total_cents integer NOT NULL,
  UNIQUE (user_id, idempotency_key));
ALTER TABLE orders ADD COLUMN IF NOT EXISTS email text NOT NULL DEFAULT '';
ALTER TABLE orders ADD COLUMN IF NOT EXISTS shipping_cents integer NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();
`;

export const orders = pgTable("orders", {
  id: uuid("id").primaryKey(), userId: text("user_id").notNull(), idempotencyKey: text("idempotency_key").notNull(),
  requestHash: text("request_hash").notNull(), status: text("status").notNull(),
  items: jsonb("items").$type<Item[]>().notNull(), totalCents: integer("total_cents").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  email: text("email").notNull(), shippingCents: integer("shipping_cents").notNull(),
});

export type Prices = (ids: string[]) => Promise<Map<string, number>>;
export type Quote = (cep: string, units: number) => Promise<number>;
export class CheckoutError extends Error {
  constructor(message: string, public statusCode: number) { super(message); }
}

export type Checkout = { userId: string; email: string; key: string; items: Item[]; paymentToken: string; cep: string; card?: Card };

export async function createOrder(db: Db, prices: Prices, quote: Quote, c: Checkout) {
  const { userId, email, key, items, paymentToken, cep, card } = c;
  const sorted = [...items].sort((a, b) => a.variantId.localeCompare(b.variantId));
  const requestHash = createHash("sha256").update(JSON.stringify([cep, sorted.map((i) => [i.variantId, i.quantity])])).digest("hex");
  const price = await prices(sorted.map((i) => i.variantId)); // o preço nunca vem do cliente
  const itemsCents = sorted.reduce((sum, i) => {
    const p = price.get(i.variantId);
    if (p === undefined) throw new CheckoutError("produto inexistente", 422);
    return sum + p * i.quantity;
  }, 0);
  const shippingCents = await quote(cep, sorted.reduce((n, i) => n + i.quantity, 0));
  const totalCents = itemsCents + shippingCents;

  return db.transaction(async (tx) => {
    const [created] = await tx.insert(orders)
      .values({ id: randomUUID(), userId, idempotencyKey: key, requestHash, status: "PENDING", items: sorted, totalCents, email, shippingCents })
      .onConflictDoNothing().returning();
    if (created) {
      // outbox: pedido e evento na mesma transação
      await emit(tx, "order.created", { orderId: created.id, userId, email, cep, items: sorted, totalCents, paymentToken, card });
      return view(created);
    }
    // clique duplo: devolve o pedido que já existe
    const [old] = await tx.select().from(orders).where(and(eq(orders.userId, userId), eq(orders.idempotencyKey, key)));
    if (old!.requestHash !== requestHash) throw new CheckoutError("Idempotency-Key reutilizada com outro pedido", 409);
    return view(old!);
  });
}

export const view = ({ id, status, items, totalCents, shippingCents }: typeof orders.$inferSelect) =>
  ({ id, status, items, totalCents, shippingCents });

async function transition(tx: Tx, orderId: string, to: "PAID" | "CANCELLED") {
  const [o] = await tx.update(orders).set({ status: to })
    .where(and(eq(orders.id, orderId), eq(orders.status, "PENDING"))).returning();
  return o;
}

async function cancel(tx: Tx, orderId: string) {
  const o = await transition(tx, orderId, "CANCELLED");
  if (o) await emit(tx, "order.cancelled", { orderId, userId: o.userId, email: o.email });
}

export const handlers: Handlers = {
  async "payment.succeeded"(tx, { orderId }) {
    const o = await transition(tx, orderId, "PAID");
    if (o) await emit(tx, "order.paid", { orderId, userId: o.userId, email: o.email });
  },
  "payment.failed": (tx, { orderId }) => cancel(tx, orderId),
  "stock.rejected": (tx, { orderId }) => cancel(tx, orderId),
};

/**
 * Pedidos parados: não cancela aqui. Pergunta ao pagamento, que é quem sabe se já houve cobrança.
 * Repete a cada intervalo enquanto o pedido continuar pendente.
 */
export async function requestExpirations(db: Db, olderThanSeconds: number) {
  await db.transaction(async (tx) => {
    const { rows } = await tx.execute(sql`SELECT id FROM orders WHERE status = 'PENDING'
      AND created_at <= now() - make_interval(secs => ${olderThanSeconds}) ORDER BY created_at LIMIT 100 FOR UPDATE SKIP LOCKED`);
    for (const r of rows) await emit(tx, "order.expire_requested", { orderId: r.id as string });
  });
}
