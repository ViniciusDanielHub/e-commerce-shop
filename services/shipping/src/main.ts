import "reflect-metadata";
import { Body, Controller, Get, HttpCode, HttpException, Inject, Module, Param, Post } from "@nestjs/common";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { QuoteBody, type ShippingOption } from "@shop/contracts";
import { consume, emit, env, kafkaBus, openDb, serve, startRelay, type Db } from "@shop/platform";
import { handlers, SCHEMA } from "./domain.ts";
import { ratesFromEnv, type Parcel } from "./provider.ts";

const provider = ratesFromEnv();
console.log(`frete: ${provider.name}`);
const cache = new Map<string, { at: number; options: ShippingOption[] }>();

@Controller()
class Shipping {
  constructor(@Inject("DB") private db: Db) {}

  @Post("shipping/quote")
  @HttpCode(200)
  async quote(@Body() body: unknown) {
    const { cep, items } = QuoteBody.parse(body);
    const key = JSON.stringify([cep, items.map((i) => [i.variantId, i.quantity]).sort()]);
    // o checkout recebe o mesmo valor que o cliente acabou de ver
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < 10 * 60_000) return { options: hit.options };
    const res = await fetch(`${env("CATALOG_URL", "http://localhost:4002")}/internal/variants?ids=${items.map((i) => i.variantId).join(",")}`, {
      headers: { "x-internal-token": env("INTERNAL_TOKEN", "dev-internal-token") }, signal: AbortSignal.timeout(2000),
    });
    if (!res.ok) throw new Error(`catálogo ${res.status}`);
    const found = new Map(((await res.json()) as Omit<Parcel, "quantity">[]).map((v) => [v.id, v]));
    const parcels = items.map((i) => {
      const v = found.get(i.variantId);
      if (!v) throw new HttpException("produto indisponível", 422);
      return { ...v, quantity: i.quantity };
    });
    const options = await provider.rates(cep, parcels).catch((e) => {
      console.error("frete", e.message);
      throw new HttpException("não foi possível calcular o frete agora", 503);
    });
    if (!options.length) throw new HttpException("nenhuma transportadora atende este pedido", 422);
    if (cache.size >= 1000) cache.clear();
    cache.set(key, { at: Date.now(), options });
    return { options };
  }

  @Get("admin/shipments")
  async list() {
    return (await this.db.execute(sql`SELECT order_id AS "orderId", email, cep, status, service, tracking_code AS "trackingCode"
      FROM shipments WHERE status IN ('ready','shipped') ORDER BY status LIMIT 100`)).rows;
  }

  @Post("admin/shipments/:id/ship")
  async ship(@Param("id") id: string, @Body() body: unknown) {
    const orderId = z.uuid().parse(id);
    const { trackingCode } = z.object({ trackingCode: z.string().min(3).max(60) }).parse(body);
    await this.db.transaction(async (tx) => {
      const { rows } = await tx.execute(sql`UPDATE shipments SET status = 'shipped', tracking_code = ${trackingCode}
        WHERE order_id = ${orderId} AND status = 'ready' RETURNING email`);
      if (!rows[0]) throw new HttpException("envio não está pronto", 409);
      await emit(tx, "shipment.shipped", { orderId, email: rows[0].email as string, trackingCode });
    });
    return { ok: true };
  }
}

const db = await openDb(env("DATABASE_URL_SHIPPING", "postgres://shop:shop@localhost:5432/shipping"), SCHEMA);
const bus = await kafkaBus(env("KAFKA_BROKERS", "localhost:9092"));

@Module({ controllers: [Shipping], providers: [{ provide: "DB", useValue: db }] })
class App {}

await consume(bus, "shipping", db, handlers);
startRelay(db, bus);
await serve(App, Number(process.env.PORT ?? 4007), { internal: true });
