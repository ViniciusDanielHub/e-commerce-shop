import { createHmac, randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import pg from "pg";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { TOPIC, type Event } from "@shop/contracts";
import { consume, flushOutbox, openDb, type Bus, type Db } from "@shop/platform";
import * as order from "../services/order/src/domain.ts";
import * as inventory from "../services/inventory/src/domain.ts";
import * as payment from "../services/payment/src/domain.ts";
import * as shipping from "../services/shipping/src/domain.ts";
import { fakeProvider, mercadoPagoProvider, stripeProvider, verifyMercadoPago, verifySignature, type Provider } from "../services/payment/src/provider.ts";

const ADMIN = process.env.TEST_DATABASE_URL ?? "postgres://shop:shop@localhost:5432/postgres";
const [M, LAST] = ["00000000-0000-4000-8000-000000000001", "00000000-0000-4000-8000-000000000002"];
const queue: Event[] = [];
const subs: ((e: Event) => Promise<void>)[] = [];
const bus: Bus = { publish: async (_k, e) => void queue.push(e), subscribe: async (_g, h) => void subs.push(h) };
let odb: Db, idb: Db, pdb: Db;
let charges = 0;
const provider: Provider = (i) => { charges++; return fakeProvider(i); };
const prices: order.Prices = async (ids) => new Map(ids.map((id) => [id, 5990]));

/** Entrega tudo (cada evento DUAS vezes, para provar a idempotência). */
async function drain() {
  for (;;) {
    for (const db of [odb, idb, pdb]) await flushOutbox(db, bus);
    const e = queue.shift();
    if (!e) return;
    for (const h of subs) { await h(e); await h(e); }
  }
}
const buy = (variantId: string, token = "ok", key: string = randomUUID()) =>
  order.createOrder(odb, prices, async () => 1500,
    { userId: "u1", email: "u1@x.com", cep: "01001000", key, items: [{ variantId, quantity: 1 }], paymentToken: token });
const status = async (id: string) => (await odb.execute(sql`SELECT status FROM orders WHERE id = ${id}`)).rows[0]!.status;
const stock = async (v: string) => (await idb.execute(sql`SELECT on_hand, reserved FROM stock WHERE variant_id = ${v}`)).rows[0];

beforeAll(async () => {
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  const open = async (name: string, schema: string) => {
    await admin.query(`DROP DATABASE IF EXISTS test_${name} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE test_${name}`);
    const u = new URL(ADMIN);
    u.pathname = `/test_${name}`;
    return openDb(u.href, schema);
  };
  odb = await open("orders", order.SCHEMA);
  idb = await open("inventory", inventory.SCHEMA);
  pdb = await open("payment", payment.SCHEMA);
  await admin.end();
  await consume(bus, `order.${TOPIC}`, odb, order.handlers);
  await consume(bus, "inventory", idb, inventory.handlers);
  await consume(bus, "payment", pdb, payment.handlers(provider));
});

describe("saga do checkout", () => {
  it("clique duplo gera um pedido e uma cobrança", async () => {
    const key = randomUUID();
    const [a, b] = await Promise.all([buy(M, "ok", key), buy(M, "ok", key)]);
    expect(a.id).toBe(b.id);
    expect(a.totalCents).toBe(7490);
    await drain();
    expect(await status(a.id)).toBe("PAID");
    expect(charges).toBe(1);
    expect(await stock(M)).toEqual({ on_hand: 9, reserved: 0 });
  });

  it("pagamento recusado libera o estoque", async () => {
    const o = await buy(M, "recusar");
    await drain();
    expect(await status(o.id)).toBe("CANCELLED");
    expect(await stock(M)).toEqual({ on_hand: 9, reserved: 0 });
  });

  it("dois clientes não levam a última unidade", async () => {
    const [a, b] = await Promise.all([buy(LAST), buy(LAST)]);
    await drain();
    expect([await status(a.id), await status(b.id)].sort()).toEqual(["CANCELLED", "PAID"]);
    expect(await stock(LAST)).toEqual({ on_hand: 0, reserved: 0 });
  });

  it("reservas simultâneas em transações paralelas não vendem a mais", async () => {
    await idb.execute(sql`UPDATE stock SET on_hand = 3 WHERE variant_id = ${LAST}`);
    await Promise.all(Array.from({ length: 10 }, () => idb.transaction((tx) =>
      inventory.handlers["order.created"]!(tx, { orderId: randomUUID(), userId: "u", email: "u@x.com", cep: "01001000", totalCents: 1, paymentToken: "x",
        items: [{ variantId: LAST, quantity: 1 }] }))));
    expect(await stock(LAST)).toEqual({ on_hand: 3, reserved: 3 });
  });

  it("mesma Idempotency-Key com outro conteúdo é rejeitada", async () => {
    const key = randomUUID();
    await buy(M, "ok", key);
    await expect(buy(LAST, "ok", key)).rejects.toMatchObject({ statusCode: 409 });
  });

  it("webhook repetido só tem efeito uma vez; assinatura falsa é recusada", async () => {
    const id = randomUUID();
    await pdb.execute(sql`INSERT INTO payments VALUES (${id}, 100, NULL, 'pending', 'pi_1')`);
    await payment.applyWebhook(pdb, "evt_1", "pi_1", "succeeded");
    await payment.applyWebhook(pdb, "evt_1", "pi_1", "succeeded");
    await payment.applyWebhook(pdb, "evt_2", "pi_1", "succeeded");
    const n = await pdb.execute(sql`SELECT count(*)::int AS n FROM outbox WHERE key = ${id}`);
    expect(n.rows[0]!.n).toBe(1);

    const t = Math.floor(Date.now() / 1000);
    const good = `t=${t},v1=${createHmac("sha256", "s").update(`${t}.{}`).digest("hex")}`;
    expect(verifySignature("{}", good, "s")).toBe(true);
    expect(verifySignature("{}", good, "outro")).toBe(false);
  });

  it("pedido parado expira e devolve o estoque, sem cobrar", async () => {
    await drain();
    await idb.execute(sql`UPDATE stock SET on_hand = 5, reserved = 0 WHERE variant_id = ${M}`);
    const before = charges;
    // o pagamento recebe o pedido, mas "perde" a reserva: simula um evento que sumiu
    const o = await buy(M);
    await flushOutbox(odb, bus);
    const created = queue.shift()!;
    for (const h of subs) await h(created);
    await idb.execute(sql`DELETE FROM outbox WHERE key = ${o.id}`);
    await order.requestExpirations(odb, 0);
    await drain();
    expect(await status(o.id)).toBe("CANCELLED");
    expect(charges).toBe(before);
    expect(await stock(M)).toEqual({ on_hand: 5, reserved: 0 });
  });

  it("evento que sempre falha vai para dead_letters", async () => {
    const own: ((e: Event) => Promise<void>)[] = [];
    await consume({ ...bus, subscribe: async (_g, h) => void own.push(h) }, "x", odb,
      { "product.updated": async () => { throw new Error("quebrado"); } }, 2);
    await own[0]!({ id: randomUUID(), type: "product.updated", data: { productId: "p" } });
    const r = await odb.execute(sql`SELECT count(*)::int AS n FROM dead_letters`);
    expect(r.rows[0]!.n).toBe(1);
  });

  it("frete em centavos cresce com a quantidade", () => {
    expect(shipping.quote("01001000", 3).priceCents).toBe(1900);
  });

  it("antifraude bloqueia sem chamar o provedor", async () => {
    let called = 0;
    const h = payment.handlers(async (i) => { called++; return fakeProvider(i); }, undefined,
      { maxAmountCents: 10_000, maxAttemptsPerHour: 2, maxDeclinesPerDay: 3 });
    const attempt = async (totalCents: number, userId: string) => {
      const orderId = randomUUID();
      await pdb.transaction(async (tx) => {
        await h["order.created"]!(tx, { orderId, userId, email: "f@x.com", cep: "01001000", items: [], totalCents, paymentToken: "ok" });
        await h["stock.reserved"]!(tx, { orderId });
      });
      return (await pdb.execute(sql`SELECT status, token, decline_reason FROM payments WHERE order_id = ${orderId}`)).rows[0]!;
    };
    expect((await attempt(20_000, "rico")).status).toBe("failed");
    expect(called).toBe(0);
    for (const n of [1, 2]) expect((await attempt(100, "rapido")).status, `tentativa ${n}`).toBe("succeeded");
    expect(await attempt(100, "rapido")).toMatchObject({ status: "failed", token: null, decline_reason: "antifraude: muitas tentativas" });
    expect(called).toBe(2);
  });

  it("Stripe e Mercado Pago: estados, 3-D Secure e assinatura", async () => {
    const reply = (status: number, body: object) => vi.stubGlobal("fetch", async () => new Response(JSON.stringify(body), { status }));
    const input = { orderId: "o1", amountCents: 7490, token: "t", email: "a@x.com" };
    reply(200, { id: "pi_1", status: "requires_action", client_secret: "sec" });
    expect(await stripeProvider("k")(input)).toEqual({ status: "pending", ref: "pi_1", clientSecret: "sec" });
    reply(400, { error: {} });
    expect((await stripeProvider("k")(input)).status).toBe("failed");
    reply(201, { id: 123, status: "approved" });
    expect(await mercadoPagoProvider("k")(input)).toEqual({ status: "succeeded", ref: "123" });
    reply(500, {});
    await expect(mercadoPagoProvider("k")(input)).rejects.toThrow();
    vi.unstubAllGlobals();

    const v1 = createHmac("sha256", "s").update("id:123;request-id:r;ts:1;").digest("hex");
    expect(verifyMercadoPago("123", "r", `ts=1,v1=${v1}`, "s")).toBe(true);
    expect(verifyMercadoPago("124", "r", `ts=1,v1=${v1}`, "s")).toBe(false);
  });
});
