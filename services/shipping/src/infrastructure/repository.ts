import { sql } from "drizzle-orm";
import { emit, type Db, type Tx } from "@shop/platform";
import type { Shipment, ShipmentEvents, ShipmentRepository, ShipmentTx } from "../application/ports.ts";

export const SCHEMA = `
CREATE TABLE IF NOT EXISTS shipments (order_id uuid PRIMARY KEY, email text NOT NULL, cep text NOT NULL,
  status text NOT NULL, tracking_code text);
ALTER TABLE shipments ADD COLUMN IF NOT EXISTS service text;
`;

export const shipmentEvents = (tx: Tx): ShipmentEvents => ({
  async create({ orderId, email, cep, service }) {
    await tx.execute(sql`INSERT INTO shipments (order_id, email, cep, status, service)
      VALUES (${orderId}, ${email}, ${cep}, 'waiting', ${service}) ON CONFLICT DO NOTHING`);
  },
  async transition(orderId, from, to) {
    await tx.execute(sql`UPDATE shipments SET status = ${to} WHERE order_id = ${orderId} AND status = ${from}`);
  },
});

const writer = (tx: Tx): ShipmentTx => ({
  async markShipped(orderId, trackingCode) {
    const { rows } = await tx.execute(sql`UPDATE shipments SET status = 'shipped', tracking_code = ${trackingCode}
      WHERE order_id = ${orderId} AND status = 'ready' RETURNING email`);
    return rows[0]?.email as string | undefined;
  },
  emit: (type, data) => emit(tx, type, data),
});

export const shipmentRepository = (db: Db): ShipmentRepository => ({
  transaction: (work) => db.transaction((tx) => work(writer(tx))),
  async listOpen() {
    return (await db.execute(sql`SELECT order_id AS "orderId", email, cep, status, service, tracking_code AS "trackingCode"
      FROM shipments WHERE status IN ('ready','shipped') ORDER BY status LIMIT 100`)).rows as Shipment[];
  },
});
