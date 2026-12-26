import { createHash, randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { integer, jsonb, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { emit, type Db, type Handlers, type Tx } from "@shop/platform";
import type { Item } from "@shop/contracts";

export const SCHEMA = `
CREATE TABLE IF NOT EXISTS orders (id uuid PRIMARY KEY, user_id text NOT NULL, idempotency_key text NOT NULL,
  request_hash text NOT NULL, status text NOT NULL, items jsonb NOT NULL, total_cents integer NOT NULL,
  UNIQUE (user_id, idempotency_key));
`;

export const orders = pgTable("orders", {
  id: uuid("id").primaryKey(), userId: text("user_id").notNull(), idempotencyKey: text("idempotency_key").notNull(),
  requestHash: text("request_hash").notNull(), status: text("status").notNull(),
  items: jsonb("items").$type<Item[]>().notNull(), totalCents: integer("total_cents").notNull(),
});

export type Prices = (ids: string[]) => Promise<Map<string, number>>;
export class CheckoutError extends Error {
  constructor(message: string, public statusCode: number) { super(message); }
}

export async function createOrder(db: Db, prices: Prices, userId: string, key: string, items: Item[], paymentToken: string) {
  const sorted = [...items].sort((a, b) => a.variantId.localeCompare(b.variantId));
  const requestHash = createHash("sha256").update(JSON.stringify(sorted.map((i) => [i.variantId, i.quantity]))).digest("hex");
  const price = await prices(sorted.map((i) => i.variantId)); // o preço nunca vem do cliente
  const totalCents = sorted.reduce((sum, i) => {
    const p = price.get(i.variantId);
    if (p === undefined) throw new CheckoutError("produto inexistente", 422);
    return sum + p * i.quantity;
  }, 0);

  return db.transaction(async (tx) => {
    const [created] = await tx.insert(orders)
      .values({ id: randomUUID(), userId, idempotencyKey: key, requestHash, status: "PENDING", items: sorted, totalCents })
      .onConflictDoNothing().returning();
    if (created) {
      // outbox: pedido e evento na mesma transação
      await emit(tx, "order.created", { orderId: created.id, userId, items: sorted, totalCents, paymentToken });
      return view(created);
    }
    // clique duplo: devolve o pedido que já existe
    const [old] = await tx.select().from(orders).where(and(eq(orders.userId, userId), eq(orders.idempotencyKey, key)));
    if (old!.requestHash !== requestHash) throw new CheckoutError("Idempotency-Key reutilizada com outro pedido", 409);
    return view(old!);
  });
}

export const view = ({ id, status, items, totalCents }: typeof orders.$inferSelect) => ({ id, status, items, totalCents });

async function transition(tx: Tx, orderId: string, to: "PAID" | "CANCELLED") {
  const [o] = await tx.update(orders).set({ status: to })
    .where(and(eq(orders.id, orderId), eq(orders.status, "PENDING"))).returning();
  return o;
}

export const handlers: Handlers = {
  async "payment.succeeded"(tx, { orderId }) {
    const o = await transition(tx, orderId, "PAID");
    if (o) await emit(tx, "order.paid", { orderId, userId: o.userId });
  },
  async "payment.failed"(tx, { orderId }) { await transition(tx, orderId, "CANCELLED"); },
  async "stock.rejected"(tx, { orderId }) { await transition(tx, orderId, "CANCELLED"); },
};
