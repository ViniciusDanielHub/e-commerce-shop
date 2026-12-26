import { sql } from "drizzle-orm";
import type { Handlers } from "@shop/platform";

export const SCHEMA = `
CREATE TABLE IF NOT EXISTS shipments (order_id uuid PRIMARY KEY, email text NOT NULL, cep text NOT NULL,
  status text NOT NULL, tracking_code text);
ALTER TABLE shipments ADD COLUMN IF NOT EXISTS service text;
`;

export const handlers: Handlers = {
  async "order.created"(tx, { orderId, email, cep, shippingService }) {
    await tx.execute(sql`INSERT INTO shipments (order_id, email, cep, status, service)
      VALUES (${orderId}, ${email}, ${cep}, 'waiting', ${shippingService}) ON CONFLICT DO NOTHING`);
  },
  async "order.paid"(tx, { orderId }) {
    await tx.execute(sql`UPDATE shipments SET status = 'ready' WHERE order_id = ${orderId} AND status = 'waiting'`);
  },
  async "order.cancelled"(tx, { orderId }) {
    await tx.execute(sql`UPDATE shipments SET status = 'cancelled' WHERE order_id = ${orderId} AND status = 'waiting'`);
  },
  // segura o envio enquanto o reembolso está em andamento
  async "order.refund_requested"(tx, { orderId }) {
    await tx.execute(sql`UPDATE shipments SET status = 'refunding' WHERE order_id = ${orderId} AND status = 'ready'`);
  },
  async "order.refund_failed"(tx, { orderId }) {
    await tx.execute(sql`UPDATE shipments SET status = 'ready' WHERE order_id = ${orderId} AND status = 'refunding'`);
  },
  async "order.refunded"(tx, { orderId }) {
    await tx.execute(sql`UPDATE shipments SET status = 'cancelled' WHERE order_id = ${orderId} AND status = 'refunding'`);
  },
};
