import { createHmac, timingSafeEqual } from "node:crypto";

export type Charge = { status: "succeeded" | "failed" | "pending"; ref: string };
export type Provider = (input: { orderId: string; amountCents: number; token: string }) => Promise<Charge>;

/** Para desenvolvimento e testes: token "recusar" é negado. */
export const fakeProvider: Provider = async ({ orderId, token }) =>
  ({ status: token === "recusar" ? "failed" : "succeeded", ref: `fake_${orderId}` });

export const stripeProvider = (secretKey: string): Provider => async ({ orderId, amountCents, token }) => {
  const res = await fetch("https://api.stripe.com/v1/payment_intents", {
    method: "POST",
    signal: AbortSignal.timeout(15_000),
    // Idempotency-Key: repetir a chamada não cobra de novo
    headers: { authorization: `Bearer ${secretKey}`, "idempotency-key": `order_${orderId}` },
    body: new URLSearchParams({
      amount: String(amountCents), currency: "brl", payment_method: token, confirm: "true",
      "automatic_payment_methods[enabled]": "true", "automatic_payment_methods[allow_redirects]": "never",
      "metadata[order_id]": orderId,
    }),
  });
  const body: any = await res.json();
  if (res.status === 402) return { status: "failed", ref: body.error?.payment_intent?.id ?? `recusado_${orderId}` };
  if (!res.ok) throw new Error(`Stripe ${res.status}: ${body.error?.message}`); // erro transitório: Kafka tenta de novo
  const status = body.status === "succeeded" ? "succeeded" : body.status === "canceled" ? "failed" : "pending";
  return { status, ref: body.id };
};

/** Tenta cancelar uma cobrança pendente. `false` = não deu (pode já ter sido paga). */
export type Cancel = (ref: string) => Promise<boolean>;

export const stripeCancel = (secretKey: string): Cancel => async (ref) => {
  const res = await fetch(`https://api.stripe.com/v1/payment_intents/${encodeURIComponent(ref)}/cancel`, {
    method: "POST", headers: { authorization: `Bearer ${secretKey}` }, signal: AbortSignal.timeout(15_000),
  });
  if (res.status >= 500 || res.status === 429) throw new Error(`Stripe ${res.status}`);
  return res.ok;
};

/** Formato de assinatura do Stripe: "t=<unix>,v1=<hmac sha256 de t.corpo>". */
export function verifySignature(raw: string, header: string, secret: string, now = Date.now() / 1000) {
  const parts = header.split(",").map((p) => p.split("="));
  const t = parts.find(([k]) => k === "t")?.[1];
  if (!t || !(Math.abs(now - Number(t)) <= 300)) return false;
  const expected = Buffer.from(createHmac("sha256", secret).update(`${t}.${raw}`).digest("hex"));
  return parts.some(([k, v]) => k === "v1" && v?.length === expected.length && timingSafeEqual(Buffer.from(v), expected));
}
