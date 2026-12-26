import { and, desc, eq } from "drizzle-orm";
import { boolean, integer, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import type { Item } from "@shop/contracts";
import { emit, type Db, type Tx } from "@shop/platform";
import type { OrderReader, OrderRepository, OrderTx } from "../application/ports.ts";
import type { Status } from "../domain/order.ts";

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

const orders = pgTable("orders", {
  id: uuid("id").primaryKey(), userId: text("user_id").notNull(), idempotencyKey: text("idempotency_key").notNull(),
  requestHash: text("request_hash").notNull(), status: text("status").$type<Status>().notNull(),
  items: jsonb("items").$type<Item[]>().notNull(), totalCents: integer("total_cents").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  email: text("email").notNull(), shippingCents: integer("shipping_cents").notNull(),
  refundFailed: boolean("refund_failed").notNull().default(false),
  shippingService: text("shipping_service").notNull().default(""),
});

const reader = (db: Db | Tx): OrderReader => ({
  findByKey: async (userId, key) => (await db.select().from(orders).where(and(eq(orders.userId, userId), eq(orders.idempotencyKey, key))))[0],
  findById: async (id) => (await db.select().from(orders).where(eq(orders.id, id)))[0],
  listRecent: (limit) => db.select().from(orders).orderBy(desc(orders.createdAt)).limit(limit),
});

const writer = (tx: Tx): OrderTx => ({
  ...reader(tx),
  insert: async (order) => (await tx.insert(orders).values(order).onConflictDoNothing().returning())[0],
  transition: async (id, from, to, extra = {}) =>
    (await tx.update(orders).set({ status: to, ...extra }).where(and(eq(orders.id, id), eq(orders.status, from))).returning())[0],
  emit: (type, data) => emit(tx, type, data),
});

export const orderRepository = (db: Db): OrderRepository => ({
  ...reader(db),
  transaction: (work) => db.transaction((tx) => work(writer(tx))),
});
