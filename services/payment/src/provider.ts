import { createHmac, timingSafeEqual } from "node:crypto";
import type { Card } from "@shop/contracts";

export type Status = "succeeded" | "failed" | "pending";
/** `clientSecret`: o banco pediu autenticação (3-D Secure) e o navegador precisa concluir. */
export type Charge = { status: Status; ref: string; clientSecret?: string };
export type ChargeInput = { orderId: string; amountCents: number; token: string; email?: string; card?: Card };
export type Provider = (input: ChargeInput) => Promise<Charge>;
/** Tenta cancelar uma cobrança pendente. `false` = não deu (pode já ter sido paga). */
export type Cancel = (ref: string) => Promise<boolean>;

const timeout = () => AbortSignal.timeout(15_000);
/** Dados inválidos não melhoram com repetição; credencial errada, limite e erro 5xx, sim. */
const permanent = (status: number) => [400, 402, 404, 422].includes(status);

/** Para desenvolvimento e testes: token "recusar" é negado. */
export const fakeProvider: Provider = async ({ orderId, token }) =>
  ({ status: token === "recusar" ? "failed" : "succeeded", ref: `fake_${orderId}` });

export const stripeProvider = (secretKey: string): Provider => async ({ orderId, amountCents, token }) => {
  const res = await fetch("https://api.stripe.com/v1/payment_intents", {
    method: "POST",
    signal: timeout(),
    // Idempotency-Key: repetir a chamada não cobra de novo
    headers: { authorization: `Bearer ${secretKey}`, "idempotency-key": `order_${orderId}` },
    body: new URLSearchParams({
      amount: String(amountCents), currency: "brl", payment_method: token, confirm: "true",
      "payment_method_types[]": "card", "metadata[order_id]": orderId,
    }),
  });
  const body: any = await res.json();
  if (permanent(res.status)) return { status: "failed", ref: body.error?.payment_intent?.id ?? `recusado_${orderId}` };
  if (!res.ok) throw new Error(`Stripe ${res.status}: ${body.error?.message}`);
  if (body.status === "succeeded") return { status: "succeeded", ref: body.id };
  if (body.status === "canceled" || body.status === "requires_payment_method") return { status: "failed", ref: body.id };
  return { status: "pending", ref: body.id, clientSecret: body.status === "requires_action" ? body.client_secret : undefined };
};

export const stripeCancel = (secretKey: string): Cancel => async (ref) => {
  const res = await fetch(`https://api.stripe.com/v1/payment_intents/${encodeURIComponent(ref)}/cancel`, {
    method: "POST", headers: { authorization: `Bearer ${secretKey}` }, signal: timeout(),
  });
  if (res.status >= 500 || res.status === 429) throw new Error(`Stripe ${res.status}`);
  return res.ok;
};

export const mercadoPagoStatus = (s: string): Status =>
  s === "approved" ? "succeeded" : s === "rejected" || s === "cancelled" ? "failed" : "pending";

const MP = "https://api.mercadopago.com/v1/payments";

export const mercadoPagoProvider = (accessToken: string, notificationUrl?: string): Provider =>
  async ({ orderId, amountCents, token, email, card }) => {
    const res = await fetch(MP, {
      method: "POST",
      signal: timeout(),
      headers: { authorization: `Bearer ${accessToken}`, "content-type": "application/json", "x-idempotency-key": `order_${orderId}` },
      body: JSON.stringify({
        transaction_amount: amountCents / 100, // a API exige reais; a conta é sempre feita em centavos
        token, installments: card?.installments ?? 1, payment_method_id: card?.method,
        issuer_id: card?.issuerId ? Number(card.issuerId) : undefined,
        external_reference: orderId, description: `Pedido ${orderId}`, notification_url: notificationUrl,
        payer: { email, identification: card?.docNumber ? { type: card.docType, number: card.docNumber } : undefined },
      }),
    });
    const body: any = await res.json();
    if (permanent(res.status)) return { status: "failed", ref: `recusado_${orderId}` };
    if (!res.ok) throw new Error(`Mercado Pago ${res.status}: ${body.message}`);
    return { status: mercadoPagoStatus(body.status), ref: String(body.id) };
  };

export const mercadoPagoGet = async (accessToken: string, id: string): Promise<Status> => {
  const res = await fetch(`${MP}/${encodeURIComponent(id)}`, { headers: { authorization: `Bearer ${accessToken}` }, signal: timeout() });
  if (!res.ok) throw new Error(`Mercado Pago ${res.status}`);
  return mercadoPagoStatus(((await res.json()) as { status: string }).status);
};

export const mercadoPagoCancel = (accessToken: string): Cancel => async (ref) => {
  const res = await fetch(`${MP}/${encodeURIComponent(ref)}`, {
    method: "PUT", signal: timeout(), body: JSON.stringify({ status: "cancelled" }),
    headers: { authorization: `Bearer ${accessToken}`, "content-type": "application/json" },
  });
  if (res.status >= 500 || res.status === 429) throw new Error(`Mercado Pago ${res.status}`);
  return res.ok;
};

const hmacMatches = (message: string, secret: string, received: string) => {
  const expected = Buffer.from(createHmac("sha256", secret).update(message).digest("hex"));
  const got = Buffer.from(received);
  return got.length === expected.length && timingSafeEqual(got, expected);
};
const pairs = (header: string) => header.split(",").map((p) => p.trim().split("="));

/** Assinatura do Stripe: "t=<unix>,v1=<hmac sha256 de t.corpo>". */
export function verifySignature(raw: string, header: string, secret: string, now = Date.now() / 1000) {
  const parts = pairs(header);
  const t = parts.find(([k]) => k === "t")?.[1];
  if (!t || !(Math.abs(now - Number(t)) <= 300)) return false;
  return parts.some(([k, v]) => k === "v1" && hmacMatches(`${t}.${raw}`, secret, v ?? ""));
}

/** Mesmo manifesto do SDK oficial do Mercado Pago. */
export function verifyMercadoPago(dataId: string, requestId: string, header: string, secret: string) {
  const parts = pairs(header);
  const ts = parts.find(([k]) => k === "ts")?.[1];
  const v1 = parts.find(([k]) => k === "v1")?.[1];
  if (!ts || !v1) return false;
  const manifest = `${dataId ? `id:${dataId.toLowerCase()};` : ""}${requestId ? `request-id:${requestId};` : ""}ts:${ts};`;
  return hmacMatches(manifest, secret, v1);
}

/** Estorno total. Com `refundRef`, só consulta o estorno já criado. */
export type Refund = (input: { ref: string; key: string; refundRef?: string }) => Promise<{ status: Status; ref: string | null }>;

export const fakeRefund: Refund = async ({ ref }) => ({ status: "succeeded", ref: `re_${ref}` });

const stripeRefundStatus = (s: string): Status =>
  s === "succeeded" ? "succeeded" : s === "failed" || s === "canceled" ? "failed" : "pending";

export const stripeRefund = (secretKey: string): Refund => async ({ ref, key, refundRef }) => {
  const res = await fetch(`https://api.stripe.com/v1/refunds${refundRef ? `/${encodeURIComponent(refundRef)}` : ""}`, {
    method: refundRef ? "GET" : "POST", signal: timeout(),
    headers: { authorization: `Bearer ${secretKey}`, ...(refundRef ? {} : { "idempotency-key": key }) },
    body: refundRef ? undefined : new URLSearchParams({ payment_intent: ref }),
  });
  const body: any = await res.json();
  if (body.error?.code === "charge_already_refunded") return { status: "succeeded", ref: null };
  if (permanent(res.status)) return { status: "failed", ref: null };
  if (!res.ok) throw new Error(`Stripe ${res.status}: ${body.error?.message}`);
  return { status: stripeRefundStatus(body.status), ref: body.id };
};

export const mercadoPagoRefund = (accessToken: string): Refund => async ({ ref, key, refundRef }) => {
  const res = await fetch(`${MP}/${encodeURIComponent(ref)}/refunds${refundRef ? `/${encodeURIComponent(refundRef)}` : ""}`, {
    method: refundRef ? "GET" : "POST", signal: timeout(),
    headers: { authorization: `Bearer ${accessToken}`, "content-type": "application/json", ...(refundRef ? {} : { "x-idempotency-key": key }) },
  });
  const body: any = await res.json();
  if (permanent(res.status)) return { status: "failed", ref: null };
  if (!res.ok) throw new Error(`Mercado Pago ${res.status}: ${body.message}`);
  return { status: mercadoPagoStatus(body.status), ref: String(body.id) };
};
