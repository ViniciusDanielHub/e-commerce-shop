import { createHash, randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { boolean, integer, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { emit, type Db, type Handlers, type Tx } from "@shop/platform";
import type { Card, Item, OrderActivities, ShippingOption } from "@shop/contracts";
import type { Orchestrator } from "./orchestrator.ts";

export const SCHEMA = `
CREATE TABLE IF NOT EXISTS orders (id uuid PRIMARY KEY, user_id text NOT NULL, idempotency_key text NOT NULL,
  request_hash text NOT NULL, status text NOT NULL, items jsonb NOT NULL, total_cents integer NOT NULL,
  UNIQUE (user_id, idempotency_key));
ALTER TABLE orders ADD COLUMN IF NOT EXISTS email text NOT NULL DEFAULT '';
ALTER TABLE orders ADD COLUMN IF NOT EXISTS shipping_cents integer NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS refund_failed boolean NOT NULL DEFAULT false;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS shipping_service text NOT NULL DEFAULT '';
ALTER TABLE orders ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();
`;

export const orders = pgTable("orders", {
  id: uuid("id").primaryKey(), userId: text("user_id").notNull(), idempotencyKey: text("idempotency_key").notNull(),
  requestHash: text("request_hash").notNull(), status: text("status").notNull(),
  items: jsonb("items").$type<Item[]>().notNull(), totalCents: integer("total_cents").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  email: text("email").notNull(), shippingCents: integer("shipping_cents").notNull(),
  refundFailed: boolean("refund_failed").notNull().default(false),
  shippingService: text("shipping_service").notNull().default(""),
});

export type Prices = (ids: string[]) => Promise<Map<string, number>>;
export type Quote = (cep: string, items: Item[]) => Promise<ShippingOption[]>;
export class CheckoutError extends Error {
  constructor(message: string, public statusCode: number) { super(message); }
}

export type Checkout = { userId: string; email: string; key: string; items: Item[]; paymentToken: string; cep: string; shippingOption: string; shippingCents: number; card?: Card };

export async function createOrder(db: Db, prices: Prices, quote: Quote, c: Checkout) {
  const { userId, email, key, items, paymentToken, cep, card, shippingOption } = c;
  const sorted = [...items].sort((a, b) => a.variantId.localeCompare(b.variantId));
  const requestHash = createHash("sha256").update(JSON.stringify([cep, shippingOption, sorted.map((i) => [i.variantId, i.quantity])])).digest("hex");
  // repetição do mesmo pedido: devolve o que existe, mesmo que preço ou frete tenham mudado
  const existing = async (tx: Db | Tx) => {
    const [old] = await tx.select().from(orders).where(and(eq(orders.userId, userId), eq(orders.idempotencyKey, key)));
    if (old && old.requestHash !== requestHash) throw new CheckoutError("Idempotency-Key reutilizada com outro pedido", 409);
    return old && view(old);
  };
  const before = await existing(db);
  if (before) return before;
  const price = await prices(sorted.map((i) => i.variantId)); // o preço nunca vem do cliente
  const itemsCents = sorted.reduce((sum, i) => {
    const p = price.get(i.variantId);
    if (p === undefined) throw new CheckoutError("produto inexistente", 422);
    return sum + p * i.quantity;
  }, 0);
  const option = (await quote(cep, sorted)).find((o) => o.id === shippingOption);
  if (!option) throw new CheckoutError("opção de frete indisponível", 422);
  if (option.priceCents !== c.shippingCents) throw new CheckoutError("o valor do frete mudou, confira e tente de novo", 409);
  const shippingCents = option.priceCents;
  const totalCents = itemsCents + shippingCents;

  return db.transaction(async (tx) => {
    const [created] = await tx.insert(orders)
      .values({ id: randomUUID(), userId, idempotencyKey: key, requestHash, status: "PENDING", items: sorted, totalCents, email, shippingCents, shippingService: option.name })
      .onConflictDoNothing().returning();
    if (created) {
      // outbox: pedido e evento na mesma transação
      await emit(tx, "order.created", { orderId: created.id, userId, email, cep, shippingService: option.name, items: sorted, totalCents, paymentToken, card });
      return view(created);
    }
    // clique duplo simultâneo: devolve o pedido que já existe
    return (await existing(tx))!;
  });
}

export const view = ({ id, status, items, totalCents, shippingCents, shippingService }: typeof orders.$inferSelect) =>
  ({ id, status, items, totalCents, shippingCents, shippingService });

type Status = "PENDING" | "PAID" | "CANCELLED" | "REFUNDING" | "REFUNDED";

/** Só muda se o pedido ainda estiver no estado esperado: repetir a atividade não tem efeito. */
async function transition(tx: Tx, orderId: string, from: Status, to: Status, extra: { refundFailed?: boolean } = {}) {
  const [o] = await tx.update(orders).set({ status: to, ...extra })
    .where(and(eq(orders.id, orderId), eq(orders.status, from))).returning();
  return o;
}

export const activities = (db: Db): OrderActivities => ({
  markPaid: (orderId) => db.transaction(async (tx) => {
    const o = await transition(tx, orderId, "PENDING", "PAID");
    if (o) await emit(tx, "order.paid", { orderId, userId: o.userId, email: o.email });
  }),
  cancelOrder: (orderId) => db.transaction(async (tx) => {
    const o = await transition(tx, orderId, "PENDING", "CANCELLED");
    if (o) await emit(tx, "order.cancelled", { orderId, userId: o.userId, email: o.email });
  }),
  completeRefund: (orderId) => db.transaction(async (tx) => {
    const o = await transition(tx, orderId, "REFUNDING", "REFUNDED");
    if (o) await emit(tx, "order.refunded", { orderId, userId: o.userId, email: o.email });
  }),
  failRefund: (orderId) => db.transaction(async (tx) => {
    if (await transition(tx, orderId, "REFUNDING", "PAID", { refundFailed: true }))
      await emit(tx, "order.refund_failed", { orderId });
  }),
});

/** Reembolso total de um pedido pago. Pedir de novo enquanto está em andamento não faz nada. */
export async function requestRefund(db: Db, orderId: string, restock: boolean) {
  return db.transaction(async (tx) => {
    const o = await transition(tx, orderId, "PAID", "REFUNDING", { refundFailed: false });
    if (o) {
      await emit(tx, "order.refund_requested", { orderId, restock });
      return view(o);
    }
    const [current] = await tx.select().from(orders).where(eq(orders.id, orderId));
    if (!current) throw new CheckoutError("pedido não encontrado", 404);
    if (current.status !== "REFUNDING" && current.status !== "REFUNDED")
      throw new CheckoutError("só pedidos pagos podem ser reembolsados", 409);
    return view(current);
  });
}

/** Os eventos apenas iniciam ou avisam os workflows; a lógica fica no Temporal. */
export const handlers = (flows: Orchestrator): Handlers => ({
  "order.created": (_tx, d) => flows.checkout(d.orderId, d.items),
  "order.refund_requested": (_tx, d) => flows.refund(d.orderId, d.restock),
  "payment.succeeded": (_tx, d) => flows.paymentResult(d.orderId, "succeeded"),
  "payment.failed": (_tx, d) => flows.paymentResult(d.orderId, "failed"),
});
