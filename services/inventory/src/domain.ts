import { sql } from "drizzle-orm";
import { emit, type Handlers } from "@shop/platform";
import type { Item } from "@shop/contracts";

export const SCHEMA = `
CREATE TABLE IF NOT EXISTS stock (variant_id uuid PRIMARY KEY, on_hand int NOT NULL, reserved int NOT NULL DEFAULT 0,
  CHECK (reserved >= 0 AND on_hand >= reserved));
CREATE TABLE IF NOT EXISTS reservations (order_id uuid PRIMARY KEY, items jsonb NOT NULL, status text NOT NULL);
INSERT INTO stock (variant_id, on_hand) VALUES
 ('00000000-0000-4000-8000-000000000001',10),('00000000-0000-4000-8000-000000000002',1),
 ('00000000-0000-4000-8000-000000000003',25) ON CONFLICT DO NOTHING;
`;

class OutOfStock extends Error {}

export const handlers: Handlers = {
  async "order.created"(tx, { orderId, items }) {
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
      return emit(tx, "stock.rejected", { orderId });
    }
    await tx.execute(sql`INSERT INTO reservations VALUES (${orderId}, ${JSON.stringify(items)}::jsonb, 'held')`);
    await emit(tx, "stock.reserved", { orderId });
  },
  "payment.succeeded": (tx, d) => settle(tx, d.orderId, "committed"),
  "payment.failed": (tx, d) => settle(tx, d.orderId, "released"), // compensação da saga
};

async function settle(tx: Parameters<NonNullable<Handlers["order.paid"]>>[0], orderId: string, to: "committed" | "released") {
  const { rows } = await tx.execute(sql`UPDATE reservations SET status = ${to}
    WHERE order_id = ${orderId} AND status = 'held' RETURNING items`);
  for (const i of (rows[0]?.items ?? []) as Item[]) {
    const sold = to === "committed" ? i.quantity : 0;
    await tx.execute(sql`UPDATE stock SET reserved = reserved - ${i.quantity}, on_hand = on_hand - ${sold}
      WHERE variant_id = ${i.variantId}`);
  }
}
