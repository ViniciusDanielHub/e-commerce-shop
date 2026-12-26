import { sql } from "drizzle-orm";
import type { Db } from "@shop/platform";
import type { InventoryActivities, Item } from "@shop/contracts";

export const SCHEMA = `
CREATE TABLE IF NOT EXISTS stock (variant_id uuid PRIMARY KEY, on_hand int NOT NULL, reserved int NOT NULL DEFAULT 0,
  CHECK (reserved >= 0 AND on_hand >= reserved));
CREATE TABLE IF NOT EXISTS reservations (order_id uuid PRIMARY KEY, items jsonb NOT NULL, status text NOT NULL);
INSERT INTO stock (variant_id, on_hand) VALUES
 ('00000000-0000-4000-8000-000000000001',10),('00000000-0000-4000-8000-000000000002',1),
 ('00000000-0000-4000-8000-000000000003',25) ON CONFLICT DO NOTHING;
`;

class OutOfStock extends Error {}

export const activities = (db: Db): InventoryActivities => ({
  reserveStock: (orderId, items) => db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(4, hashtext(${orderId}))`);
    const { rows } = await tx.execute(sql`SELECT status FROM reservations WHERE order_id = ${orderId}`);
    if (rows[0]) return rows[0].status !== "rejected"; // atividade repetida
    let ok = true;
    try {
      await tx.transaction(async (sp) => { // savepoint: ou reserva tudo, ou nada
        // ordem fixa evita deadlock entre pedidos concorrentes
        for (const i of [...items].sort((a, b) => a.variantId.localeCompare(b.variantId))) {
          // estoque atômico: a checagem e a reserva são um único UPDATE
          const r = await sp.execute(sql`UPDATE stock SET reserved = reserved + ${i.quantity}
            WHERE variant_id = ${i.variantId} AND on_hand - reserved >= ${i.quantity}`);
          if (!r.rowCount) throw new OutOfStock();
        }
      });
    } catch (e) {
      if (!(e instanceof OutOfStock)) throw e;
      ok = false;
    }
    await tx.execute(sql`INSERT INTO reservations VALUES (${orderId}, ${JSON.stringify(items)}::jsonb, ${ok ? "held" : "rejected"})`);
    return ok;
  }),
  commitStock: (orderId) => move(db, orderId, "held", "committed", -1, -1),
  releaseStock: (orderId) => move(db, orderId, "held", "released", -1, 0),
  restock: (orderId) => move(db, orderId, "committed", "returned", 0, 1),
});

/** `reserved` e `onHand` são o sinal (-1, 0, 1) aplicado à quantidade de cada item. */
async function move(db: Db, orderId: string, from: string, to: string, reserved: number, onHand: number) {
  await db.transaction(async (tx) => {
    const { rows } = await tx.execute(sql`UPDATE reservations SET status = ${to}
      WHERE order_id = ${orderId} AND status = ${from} RETURNING items`);
    for (const i of (rows[0]?.items ?? []) as Item[]) {
      await tx.execute(sql`UPDATE stock SET reserved = reserved + ${reserved * i.quantity}::int,
        on_hand = on_hand + ${onHand * i.quantity}::int WHERE variant_id = ${i.variantId}`);
    }
  });
}
