import { createHmac, randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import pg from "pg";
import { fileURLToPath } from "node:url";
import { TestWorkflowEnvironment } from "@temporalio/testing";
import { Worker } from "@temporalio/worker";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { TOPIC, type Event } from "@shop/contracts";
import { consume, flushOutbox, openDb, type Bus, type Db } from "@shop/platform";
import { orderActivities } from "../services/order/src/application/activities.ts";
import { createOrder } from "../services/order/src/application/create-order.ts";
import type { Prices, Quote } from "../services/order/src/application/ports.ts";
import { requestRefund } from "../services/order/src/application/refunds.ts";
import { orderRepository, SCHEMA as ORDER_SCHEMA } from "../services/order/src/infrastructure/repository.ts";
import { temporalOrchestrator } from "../services/order/src/infrastructure/temporal/orchestrator.ts";
import { orderEventHandlers } from "../services/order/src/presentation/events.ts";
import { inventoryActivities } from "../services/inventory/src/application/activities.ts";
import { inventoryRepository, SCHEMA as INVENTORY_SCHEMA } from "../services/inventory/src/infrastructure/repository.ts";
import { paymentActivities } from "../services/payment/src/application/activities.ts";
import type { Provider } from "../services/payment/src/application/ports.ts";
import { applyWebhook } from "../services/payment/src/application/webhooks.ts";
import { fakeProvider, fakeRefund, mercadoPagoProvider, stripeProvider, verifyMercadoPago, verifySignature } from "../services/payment/src/infrastructure/providers.ts";
import { paymentIntake, paymentRepository, SCHEMA as PAYMENT_SCHEMA } from "../services/payment/src/infrastructure/repository.ts";
import { paymentEventHandlers } from "../services/payment/src/presentation/events.ts";
import { removeProduct, saveProduct } from "../services/catalog/src/application/products.ts";
import { sniff } from "../services/catalog/src/domain/image.ts";
import { catalogRepository } from "../services/catalog/src/infrastructure/repository.ts";
import { SCHEMA as CATALOG_SCHEMA } from "../services/catalog/src/infrastructure/schema.ts";
import { detectStorage } from "../services/catalog/src/infrastructure/storage.ts";
import { melhorEnvio, tableRates } from "../services/shipping/src/infrastructure/rates.ts";

const ADMIN = process.env.TEST_DATABASE_URL ?? "postgres://shop:shop@localhost:5432/postgres";
const [M, LAST] = ["00000000-0000-4000-8000-000000000001", "00000000-0000-4000-8000-000000000002"];
const queue: Event[] = [];
const subs: ((e: Event) => Promise<void>)[] = [];
const bus: Bus = { publish: async (_k, e) => void queue.push(e), subscribe: async (_g, h) => void subs.push(h) };
let odb: Db, idb: Db, pdb: Db, cdb: Db;
let charges = 0;
let refundDeclines = false;
const fakeSwitch = { get pending() { return false; } };
const provider: Provider = async (i) => { charges++; return fakeSwitch.pending ? { status: "pending", ref: `p_${i.orderId}` } : fakeProvider(i); };
const prices: Prices = async (ids) => new Map(ids.map((id) => [id, 5990]));

let temporal: TestWorkflowEnvironment;
const workers: { shutdown(): void }[] = [];
const runs: Promise<void>[] = [];

/** Entrega tudo (cada evento DUAS vezes) e espera os workflows terminarem. */
async function drain() {
  for (let quiet = 0; quiet < 3;) {
    for (const db of [odb, idb, pdb]) await flushOutbox(db, bus);
    const e = queue.shift();
    if (e) { quiet = 0; for (const h of subs) { await h(e); await h(e); } continue; }
    const { rows } = await odb.execute(sql`SELECT count(*)::int AS n FROM orders WHERE status IN ('PENDING', 'REFUNDING')`);
    if (rows[0]!.n === 0) quiet++;
    await new Promise((ok) => setTimeout(ok, 50));
  }
}
const rates: Quote = async () => [{ id: "padrao", name: "Padrão", priceCents: 1500, days: 2 }];
const buy = (variantId: string, token = "ok", key: string = randomUUID()) =>
  createOrder(orderRepository(odb), prices, rates,
    { userId: "u1", email: "u1@x.com", cep: "01001000", key, items: [{ variantId, quantity: 1 }], paymentToken: token, shippingOption: "padrao", shippingCents: 1500 });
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
  odb = await open("orders", ORDER_SCHEMA);
  idb = await open("inventory", INVENTORY_SCHEMA);
  pdb = await open("payment", PAYMENT_SCHEMA);
  cdb = await open("catalog", CATALOG_SCHEMA);
  await admin.end();
  const path = process.env.TEMPORAL_CLI_PATH;
  temporal = await TestWorkflowEnvironment.createLocal(path ? { server: { executable: { type: "existing-path", path } } } : {});
  const run = async (taskQueue: string, activities: object, workflowsPath?: string) => {
    const w = await Worker.create({ connection: temporal.nativeConnection, taskQueue, activities, workflowsPath });
    workers.push(w);
    runs.push(w.run());
  };
  await run("order", orderActivities(orderRepository(odb)), fileURLToPath(new URL("../services/order/src/infrastructure/temporal/workflows.ts", import.meta.url)));
  await run("inventory", inventoryActivities(inventoryRepository(idb)));
  await run("payment", paymentActivities(paymentRepository(pdb), { charge: provider,
    refund: async ({ ref }) => ({ status: refundDeclines ? "failed" : "succeeded", ref: `re_${ref}` }) }));
  await consume(bus, `order.${TOPIC}`, odb, orderEventHandlers(temporalOrchestrator(temporal.client, 2)));
  await consume(bus, "payment", pdb, paymentEventHandlers(paymentIntake));
}, 120_000);

afterAll(async () => {
  for (const w of workers) w.shutdown();
  await Promise.all(runs);
  await temporal?.teardown();
});

describe("checkout e reembolso", () => {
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
    const act = inventoryActivities(inventoryRepository(idb));
    await Promise.all(Array.from({ length: 10 }, () => act.reserveStock(randomUUID(), [{ variantId: LAST, quantity: 1 }])));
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
    await applyWebhook(paymentRepository(pdb), "evt_1", "pi_1", "succeeded");
    await applyWebhook(paymentRepository(pdb), "evt_1", "pi_1", "succeeded");
    await applyWebhook(paymentRepository(pdb), "evt_2", "pi_1", "succeeded");
    const n = await pdb.execute(sql`SELECT count(*)::int AS n FROM outbox WHERE key = ${id}`);
    expect(n.rows[0]!.n).toBe(1);

    const t = Math.floor(Date.now() / 1000);
    const good = `t=${t},v1=${createHmac("sha256", "s").update(`${t}.{}`).digest("hex")}`;
    expect(verifySignature("{}", good, "s")).toBe(true);
    expect(verifySignature("{}", good, "outro")).toBe(false);
  });

  it("cobrança pendente expira e devolve o estoque", async () => {
    await drain();
    await idb.execute(sql`UPDATE stock SET on_hand = 5, reserved = 0 WHERE variant_id = ${M}`);
    const pending = vi.spyOn(fakeSwitch, "pending", "get").mockReturnValue(true);
    const expired = await buy(M);
    await drain();
    expect(await status(expired.id)).toBe("CANCELLED");
    expect(await stock(M)).toEqual({ on_hand: 5, reserved: 0 });
    pending.mockRestore();
  }, 20_000);

  it("webhook confirma a cobrança pendente; reembolso recusado volta para PAGO", async () => {
    await idb.execute(sql`UPDATE stock SET on_hand = 5, reserved = 0 WHERE variant_id = ${M}`);
    const pending = vi.spyOn(fakeSwitch, "pending", "get").mockReturnValue(true);
    const o = await buy(M);
    const paid = async () => (await pdb.execute(sql`SELECT status FROM payments WHERE order_id = ${o.id}`)).rows[0]?.status;
    while ((await paid()) !== "pending") { // ainda não usa drain: o workflow está esperando o webhook
      await flushOutbox(odb, bus);
      for (let e; (e = queue.shift());) for (const h of subs) await h(e);
      await new Promise((ok) => setTimeout(ok, 20));
    }
    pending.mockRestore();
    await applyWebhook(paymentRepository(pdb), "evt_ok", `p_${o.id}`, "succeeded");
    await drain();
    expect(await status(o.id)).toBe("PAID");
    refundDeclines = true;
    await requestRefund(orderRepository(odb), o.id, true);
    await drain();
    refundDeclines = false;
    expect(await status(o.id)).toBe("PAID");
    expect(await stock(M)).toEqual({ on_hand: 4, reserved: 0 });
  }, 20_000);

  it("reembolso estorna uma vez e devolve o estoque", async () => {
    await idb.execute(sql`UPDATE stock SET on_hand = 5, reserved = 0 WHERE variant_id = ${M}`);
    const o = await buy(M);
    await drain();
    await requestRefund(orderRepository(odb), o.id, true);
    await requestRefund(orderRepository(odb), o.id, true);
    await drain();
    expect(await status(o.id)).toBe("REFUNDED");
    expect(await stock(M)).toEqual({ on_hand: 5, reserved: 0 });
    const r = await pdb.execute(sql`SELECT refund_status FROM payments WHERE order_id = ${o.id}`);
    expect(r.rows[0]!.refund_status).toBe("succeeded");
  });

  it("não reembolsa pedido cancelado", async () => {
    const o = await buy(M, "recusar");
    await drain();
    await expect(requestRefund(orderRepository(odb), o.id, false)).rejects.toMatchObject({ statusCode: 409 });
  });

  it("armazenamento de imagens é detectado e o tipo vem do conteúdo", () => {
    expect(detectStorage({})).toBeNull();
    expect(detectStorage({ CLOUDINARY_URL: "cloudinary://k:s@nuvem" })?.name).toBe("cloudinary");
    expect(detectStorage({ S3_BUCKET: "b", S3_PUBLIC_URL: "https://cdn.x" })?.name).toBe("s3");
    expect(() => detectStorage({ STORAGE_PROVIDER: "r2" })).toThrow();
    expect(sniff(Buffer.from([0xff, 0xd8, 0xff, 0]))?.ext).toBe("jpg");
    expect(sniff(Buffer.from("<svg/>"))).toBeNull();
  });

  it("Melhor Envio: converte unidades, ignora serviço com erro e ordena por preço", async () => {
    let sent: any;
    vi.stubGlobal("fetch", async (_u: string, init: RequestInit) => {
      sent = JSON.parse(init.body as string);
      return new Response(JSON.stringify([
        { id: 2, name: "SEDEX", price: "46.23", custom_price: "40.10", custom_delivery_time: 3, company: { name: "Correios" } },
        { id: 3, name: ".Package", error: "não atende" },
        { id: 1, name: "PAC", price: "19.99", delivery_time: 9, company: { name: "Correios" } },
      ]));
    });
    const rates = melhorEnvio({ token: "t", originCep: "01001000", contact: "a@x.com", baseUrl: "http://me" });
    const options = await rates("90570020", [{ id: "v", priceCents: 5990, quantity: 2, weightGrams: 300, widthCm: 15, heightCm: 5, lengthCm: 20 }]);
    vi.unstubAllGlobals();
    expect(sent.products[0]).toMatchObject({ weight: 0.3, insurance_value: 59.9, quantity: 2 });
    expect(options).toEqual([
      { id: "1", name: "Correios PAC", priceCents: 1999, days: 9 },
      { id: "2", name: "Correios SEDEX", priceCents: 4010, days: 3 },
    ]);
  });

  it("recusa frete diferente do que o cliente viu", async () => {
    await expect(createOrder(orderRepository(odb), prices, rates, { userId: "u1", email: "u1@x.com", cep: "01001000", key: randomUUID(),
      items: [{ variantId: M, quantity: 1 }], paymentToken: "ok", shippingOption: "padrao", shippingCents: 1 })).rejects.toMatchObject({ statusCode: 409 });
  });

  it("edita e remove produto sem apagar as variações antigas", async () => {
    const id = randomUUID();
    const repo = catalogRepository(cdb);
    const variantRows = async () => (await cdb.execute(sql`SELECT id, name FROM variants WHERE product_id = ${id}`)).rows as { id: string; name: string }[];
    const base = { slug: "bone", name: "Boné", description: "" };
    await saveProduct(repo, id, { ...base, variants: [{ name: "P", priceCents: 100 }, { name: "G", priceCents: 100 }] }, true);
    const [p, g] = (await variantRows()).sort((a, b) => b.name.localeCompare(a.name));
    await saveProduct(repo, id, { ...base, name: "Boné azul", variants: [{ id: p!.id, name: "P", priceCents: 200, weightGrams: 120 }] }, false);
    expect(await repo.activeVariants([p!.id, g!.id])).toMatchObject([{ priceCents: 200, weightGrams: 120 }]);
    await removeProduct(repo, id);
    expect(await repo.activeVariants([p!.id])).toEqual([]);
    expect(await variantRows()).toHaveLength(2);
    await saveProduct(repo, randomUUID(), { ...base, variants: [{ name: "P", priceCents: 100 }] }, true); // slug liberado
  });

  it("evento que sempre falha vai para dead_letters", async () => {
    const own: ((e: Event) => Promise<void>)[] = [];
    await consume({ ...bus, subscribe: async (_g, h) => void own.push(h) }, "x", odb,
      { "product.updated": async () => { throw new Error("quebrado"); } }, 2);
    await own[0]!({ id: randomUUID(), type: "product.updated", data: { productId: "p" } });
    const r = await odb.execute(sql`SELECT count(*)::int AS n FROM dead_letters`);
    expect(r.rows[0]!.n).toBe(1);
  });

  it("frete em centavos cresce com a quantidade", async () => {
    const [o] = await tableRates("01001000", [{ id: "v", priceCents: 1, quantity: 3, weightGrams: 1, widthCm: 1, heightCm: 1, lengthCm: 1 }]);
    expect(o!.priceCents).toBe(1900);
  });

  it("antifraude bloqueia sem chamar o provedor", async () => {
    let called = 0;
    const act = paymentActivities(paymentRepository(pdb), { charge: async (i) => { called++; return fakeProvider(i); }, refund: fakeRefund },
      { maxAmountCents: 10_000, maxAttemptsPerHour: 2, maxDeclinesPerDay: 3 });
    const attempt = async (totalCents: number, userId: string) => {
      const orderId = randomUUID();
      await pdb.transaction((tx) => paymentEventHandlers(paymentIntake)["order.created"]!(tx,
        { orderId, userId, email: "f@x.com", cep: "01001000", shippingService: "", items: [], totalCents, paymentToken: "ok" }));
      await act.chargeOrder(orderId);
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
