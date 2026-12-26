import { sql } from "drizzle-orm";
import type { Handlers } from "@shop/platform";

export const SCHEMA = `
CREATE TABLE IF NOT EXISTS shipments (order_id uuid PRIMARY KEY, email text NOT NULL, cep text NOT NULL,
  status text NOT NULL, tracking_code text);
`;

/** Tabela simples por região (1º dígito do CEP). Troque por uma transportadora real. */
export function quote(cep: string, units: number) {
  const region = Number(cep[0]);
  const base = region <= 1 ? 1500 : region <= 3 ? 2000 : region <= 7 ? 2800 : 2500;
  return { priceCents: base + 200 * (units - 1), days: region <= 1 ? 2 : region <= 3 ? 4 : 8 };
}

export const handlers: Handlers = {
  async "order.created"(tx, { orderId, email, cep }) {
    await tx.execute(sql`INSERT INTO shipments VALUES (${orderId}, ${email}, ${cep}, 'waiting') ON CONFLICT DO NOTHING`);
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
