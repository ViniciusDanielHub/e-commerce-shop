import { sql } from "drizzle-orm";
import { emit, type Db, type Tx } from "@shop/platform";
import type { PaymentIntake, PaymentRepository, PaymentState, PaymentTx } from "../application/ports.ts";
import type { History } from "../domain/fraud.ts";
import type { Payment } from "../domain/payment.ts";

export const SCHEMA = `
CREATE TABLE IF NOT EXISTS payments (order_id uuid PRIMARY KEY, amount_cents int NOT NULL, token text,
  status text NOT NULL, provider_ref text UNIQUE);
CREATE TABLE IF NOT EXISTS webhooks (id text PRIMARY KEY);
ALTER TABLE payments ADD COLUMN IF NOT EXISTS user_id text;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS email text;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS card jsonb;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS client_secret text;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS decline_reason text;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS attempted_at timestamptz;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS refund_ref text;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS refund_status text;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS refund_attempt int NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS payments_user ON payments (user_id, attempted_at);
`;

export const paymentIntake = (tx: Tx): PaymentIntake => ({
  async register({ orderId, amountCents, token, userId, email, card }) {
    await tx.execute(sql`INSERT INTO payments (order_id, amount_cents, token, status, user_id, email, card)
      VALUES (${orderId}, ${amountCents}, ${token}, 'created', ${userId}, ${email},
        ${card ? JSON.stringify(card) : null}::jsonb) ON CONFLICT DO NOTHING`);
  },
});

const writer = (tx: Tx): PaymentTx => ({
  ...paymentIntake(tx),
  async lock(orderId) {
    const { rows } = await tx.execute(sql`SELECT order_id AS "orderId", status, amount_cents AS "amountCents", token,
      user_id AS "userId", email, card, provider_ref AS "providerRef", refund_ref AS "refundRef",
      refund_status AS "refundStatus", refund_attempt AS "refundAttempt" FROM payments WHERE order_id = ${orderId} FOR UPDATE`);
    return rows[0] as Payment | undefined;
  },
  async lockByRef(ref) {
    const { rows } = await tx.execute(sql`SELECT order_id AS "orderId", status FROM payments WHERE provider_ref = ${ref} FOR UPDATE`);
    return rows[0] as Pick<Payment, "orderId" | "status"> | undefined;
  },
  async history(userId, excludeOrderId) {
    // um pedido por vez por usuário, para pedidos simultâneos não furarem o limite
    await tx.execute(sql`SELECT pg_advisory_xact_lock(3, hashtext(${userId}))`);
    const { rows } = await tx.execute(sql`SELECT
        count(*) FILTER (WHERE attempted_at > now() - interval '1 hour')::int AS attempts,
        count(*) FILTER (WHERE decline_reason = 'recusado')::int AS declines
      FROM payments WHERE user_id = ${userId} AND order_id <> ${excludeOrderId} AND attempted_at > now() - interval '1 day'`);
    return rows[0] as History;
  },
  async saveCharge(orderId, r) {
    await tx.execute(sql`UPDATE payments SET status = ${r.status}, provider_ref = ${r.ref}, token = NULL, card = NULL,
      client_secret = ${r.clientSecret ?? null}, decline_reason = ${r.declineReason}, attempted_at = now() WHERE order_id = ${orderId}`);
  },
  async expire(orderId) {
    await tx.execute(sql`UPDATE payments SET status = 'failed', token = NULL, card = NULL, client_secret = NULL WHERE order_id = ${orderId}`);
  },
  async saveRefund(orderId, status, ref, newAttempt) {
    await tx.execute(sql`UPDATE payments SET refund_status = ${status}, refund_ref = ${ref},
      refund_attempt = refund_attempt + ${newAttempt ? 1 : 0}::int WHERE order_id = ${orderId}`);
  },
  async registerWebhook(id) {
    return !!(await tx.execute(sql`INSERT INTO webhooks VALUES (${id}) ON CONFLICT DO NOTHING`)).rowCount;
  },
  async settle(ref, status) {
    await tx.execute(sql`UPDATE payments SET status = ${status}, client_secret = NULL,
      decline_reason = ${status === "failed" ? "recusado" : null} WHERE provider_ref = ${ref}`);
  },
  emit: (type, data) => emit(tx, type, data),
});

export const paymentRepository = (db: Db): PaymentRepository => ({
  transaction: (work) => db.transaction((tx) => work(writer(tx))),
  async findForUser(orderId, userId) {
    const { rows } = await db.execute(sql`SELECT status, client_secret AS "clientSecret" FROM payments
      WHERE order_id = ${orderId} AND user_id = ${userId}`);
    return rows[0] as PaymentState | undefined;
  },
});
