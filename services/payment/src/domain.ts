import { sql } from "drizzle-orm";
import { emit, type Db, type Handlers, type Tx } from "@shop/platform";
import type { Cancel, Provider } from "./provider.ts";

export const SCHEMA = `
CREATE TABLE IF NOT EXISTS payments (order_id uuid PRIMARY KEY, amount_cents int NOT NULL, token text,
  status text NOT NULL, provider_ref text UNIQUE);
CREATE TABLE IF NOT EXISTS webhooks (id text PRIMARY KEY);
`;

const announce = (tx: Tx, orderId: string, status: string) =>
  status === "succeeded" ? emit(tx, "payment.succeeded", { orderId })
    : status === "failed" ? emit(tx, "payment.failed", { orderId, reason: "recusado" })
    : Promise.resolve();

export const handlers = (charge: Provider, cancel: Cancel = async () => true): Handlers => ({
  async "order.expire_requested"(tx, { orderId }) {
    const { rows } = await tx.execute(sql`SELECT status, provider_ref FROM payments WHERE order_id = ${orderId} FOR UPDATE`);
    const p = rows[0];
    if (!p) return;
    // já resolvido: reanuncia, caso algum serviço tenha perdido o resultado
    if (p.status === "succeeded" || p.status === "failed") return announce(tx, orderId, p.status);
    if (p.status === "pending" && !(await cancel(p.provider_ref as string))) return;
    await tx.execute(sql`UPDATE payments SET status = 'failed', token = NULL WHERE order_id = ${orderId}`);
    await announce(tx, orderId, "failed");
  },
  async "order.created"(tx, { orderId, totalCents, paymentToken }) {
    await tx.execute(sql`INSERT INTO payments VALUES (${orderId}, ${totalCents}, ${paymentToken}, 'created')
      ON CONFLICT DO NOTHING`);
  },
  async "stock.reserved"(tx, { orderId }) {
    const { rows } = await tx.execute(sql`SELECT amount_cents, token FROM payments
      WHERE order_id = ${orderId} AND status = 'created' FOR UPDATE`);
    if (!rows[0]) return;
    const r = await charge({ orderId, amountCents: rows[0].amount_cents as number, token: rows[0].token as string });
    await tx.execute(sql`UPDATE payments SET status = ${r.status}, provider_ref = ${r.ref}, token = NULL
      WHERE order_id = ${orderId}`);
    await announce(tx, orderId, r.status);
  },
});

/** Webhook repetido não tem efeito: o id é gravado junto com a mudança. */
export async function applyWebhook(db: Db, id: string, ref: string, status: "succeeded" | "failed") {
  await db.transaction(async (tx) => {
    const first = await tx.execute(sql`INSERT INTO webhooks VALUES (${id}) ON CONFLICT DO NOTHING`);
    if (!first.rowCount) return;
    const { rows } = await tx.execute(sql`SELECT order_id, status FROM payments WHERE provider_ref = ${ref} FOR UPDATE`);
    // chegou antes de gravarmos a cobrança: erro faz o provedor reenviar
    if (!rows[0]) throw Object.assign(new Error("pagamento ainda não registrado"), { statusCode: 503 });
    if (rows[0].status !== "pending") return;
    await tx.execute(sql`UPDATE payments SET status = ${status} WHERE provider_ref = ${ref}`);
    await announce(tx, rows[0].order_id as string, status);
  });
}
