import { sql } from "drizzle-orm";
import type { Card, Outcome, PaymentActivities } from "@shop/contracts";
import { emit, type Db, type Handlers, type Tx } from "@shop/platform";
import { checkFraud, type Limits } from "./fraud.ts";
import { fakeRefund, type Cancel, type Provider, type Refund } from "./provider.ts";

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

const announce = (tx: Tx, orderId: string, status: string) =>
  status === "succeeded" ? emit(tx, "payment.succeeded", { orderId })
    : status === "failed" ? emit(tx, "payment.failed", { orderId, reason: "recusado" })
    : Promise.resolve();

/** Guarda o token até o workflow pedir a cobrança. Ele não vai para o histórico do Temporal. */
export const handlers: Handlers = {
  async "order.created"(tx, { orderId, totalCents, paymentToken, userId, email, card }) {
    await tx.execute(sql`INSERT INTO payments (order_id, amount_cents, token, status, user_id, email, card)
      VALUES (${orderId}, ${totalCents}, ${paymentToken}, 'created', ${userId}, ${email},
        ${card ? JSON.stringify(card) : null}::jsonb) ON CONFLICT DO NOTHING`);
  },
};

type Row = {
  status: Outcome | "created"; amount_cents: number; token: string; user_id: string; email: string; card: Card | null;
  provider_ref: string; refund_ref: string | null; refund_status: string | null; refund_attempt: number;
};

/** Trava a linha. Se o evento do pedido ainda não chegou, o erro faz o Temporal tentar de novo. */
async function lock(tx: Tx, orderId: string) {
  const { rows } = await tx.execute(sql`SELECT * FROM payments WHERE order_id = ${orderId} FOR UPDATE`);
  if (!rows[0]) throw new Error("pagamento ainda não registrado");
  return rows[0] as Row;
}

export type Gateway = { charge: Provider; cancel?: Cancel; refund?: Refund };

export const activities = (db: Db, { charge, cancel = async () => true, refund = fakeRefund }: Gateway, limits?: Limits): PaymentActivities => ({
  chargeOrder: (orderId) => db.transaction(async (tx) => {
    const p = await lock(tx, orderId);
    if (p.status !== "created") return p.status;
    const blocked = limits && (await checkFraud(tx, limits, { orderId, userId: p.user_id, amountCents: p.amount_cents }));
    const r = blocked ? { status: "failed" as const, ref: null, clientSecret: undefined }
      : await charge({ orderId, amountCents: p.amount_cents, token: p.token, email: p.email, card: p.card ?? undefined });
    const reason = blocked || (r.status === "failed" ? "recusado" : null);
    // token e documento são apagados assim que deixam de ser necessários
    await tx.execute(sql`UPDATE payments SET status = ${r.status}, provider_ref = ${r.ref}, token = NULL, card = NULL,
      client_secret = ${r.clientSecret ?? null}, decline_reason = ${reason}, attempted_at = now() WHERE order_id = ${orderId}`);
    return r.status;
  }),

  expireCharge: (orderId) => db.transaction(async (tx) => {
    const p = await lock(tx, orderId);
    if (p.status === "succeeded" || p.status === "failed") return p.status;
    if (p.status === "pending" && !(await cancel(p.provider_ref))) return "pending";
    await tx.execute(sql`UPDATE payments SET status = 'failed', token = NULL, card = NULL, client_secret = NULL WHERE order_id = ${orderId}`);
    return "failed";
  }),

  refundCharge: (orderId) => db.transaction(async (tx) => {
    const p = await lock(tx, orderId);
    if (p.status !== "succeeded") return "failed";
    if (p.refund_status === "succeeded") return "succeeded";
    const r = await refund({ ref: p.provider_ref, key: `refund_${orderId}_${p.refund_attempt}`, refundRef: p.refund_ref ?? undefined });
    // recusado: esquece a referência e troca a chave, para uma nova tentativa do lojista
    const failed = r.status === "failed";
    await tx.execute(sql`UPDATE payments SET refund_status = ${r.status}, refund_ref = ${failed ? null : r.ref},
      refund_attempt = refund_attempt + ${failed ? 1 : 0}::int WHERE order_id = ${orderId}`);
    return r.status;
  }),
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
    await tx.execute(sql`UPDATE payments SET status = ${status}, client_secret = NULL,
      decline_reason = ${status === "failed" ? "recusado" : null} WHERE provider_ref = ${ref}`);
    await announce(tx, rows[0].order_id as string, status);
  });
}
