import { sql } from "drizzle-orm";
import type { Item } from "@shop/contracts";
import type { Db, Tx } from "@shop/platform";
import type { InventoryRepository, InventoryTx, StockLevel } from "../application/ports.ts";
import type { ReservationStatus } from "../domain/stock.ts";

export const SCHEMA = `
CREATE TABLE IF NOT EXISTS stock (variant_id uuid PRIMARY KEY, on_hand int NOT NULL, reserved int NOT NULL DEFAULT 0,
  CHECK (reserved >= 0 AND on_hand >= reserved));
CREATE TABLE IF NOT EXISTS reservations (order_id uuid PRIMARY KEY, items jsonb NOT NULL, status text NOT NULL);
INSERT INTO stock (variant_id, on_hand) VALUES
 ('00000000-0000-4000-8000-000000000001',10),('00000000-0000-4000-8000-000000000002',1),
 ('00000000-0000-4000-8000-000000000003',25) ON CONFLICT DO NOTHING;
`;

class OutOfStock extends Error {}

const writer = (tx: Tx): InventoryTx => ({
  async lockReservation(orderId) {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(4, hashtext(${orderId}))`);
  },
  async reservationStatus(orderId) {
    const { rows } = await tx.execute(sql`SELECT status FROM reservations WHERE order_id = ${orderId}`);
    return rows[0]?.status as ReservationStatus | undefined;
  },
  async reserveAll(items) {
    try {
      await tx.transaction(async (sp) => { // savepoint: ou reserva tudo, ou nada
        for (const i of items) {
          // estoque atômico: a checagem e a reserva são um único UPDATE
          const r = await sp.execute(sql`UPDATE stock SET reserved = reserved + ${i.quantity}
            WHERE variant_id = ${i.variantId} AND on_hand - reserved >= ${i.quantity}`);
          if (!r.rowCount) throw new OutOfStock();
        }
      });
      return true;
    } catch (e) {
      if (!(e instanceof OutOfStock)) throw e;
      return false;
    }
  },
  async saveReservation(orderId, items, status) {
    await tx.execute(sql`INSERT INTO reservations VALUES (${orderId}, ${JSON.stringify(items)}::jsonb, ${status})`);
  },
  async moveReservation(orderId, from, to) {
    const { rows } = await tx.execute(sql`UPDATE reservations SET status = ${to}
      WHERE order_id = ${orderId} AND status = ${from} RETURNING items`);
    return (rows[0]?.items ?? []) as Item[];
  },
  async adjustStock(variantId, reserved, onHand) {
    await tx.execute(sql`UPDATE stock SET reserved = reserved + ${reserved}::int,
      on_hand = on_hand + ${onHand}::int WHERE variant_id = ${variantId}`);
  },
});

export const inventoryRepository = (db: Db): InventoryRepository => ({
  transaction: (work) => db.transaction((tx) => work(writer(tx))),
  async list() {
    return (await db.execute(sql`SELECT variant_id AS "variantId", on_hand AS "onHand", reserved FROM stock`)).rows as StockLevel[];
  },
  async setOnHand(variantId, onHand) {
    const r = await db.execute(sql`INSERT INTO stock (variant_id, on_hand) VALUES (${variantId}, ${onHand})
      ON CONFLICT (variant_id) DO UPDATE SET on_hand = excluded.on_hand WHERE stock.reserved <= excluded.on_hand`);
    return !!r.rowCount;
  },
});
