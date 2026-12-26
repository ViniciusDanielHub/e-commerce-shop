import "reflect-metadata";
import { Body, Controller, Get, HttpException, Inject, Module, Param, Post, Query } from "@nestjs/common";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { consume, emit, env, kafkaBus, openDb, serve, startRelay, type Db } from "@shop/platform";
import { handlers, quote, SCHEMA } from "./domain.ts";

@Controller()
class Shipping {
  constructor(@Inject("DB") private db: Db) {}

  @Get("shipping/quote")
  quote(@Query() query: unknown) {
    const { cep, units } = z.object({ cep: z.string().regex(/^\d{8}$/), units: z.coerce.number().int().min(1).max(5000) }).parse(query);
    return quote(cep, units);
  }

  @Get("admin/shipments")
  async list() {
    return (await this.db.execute(sql`SELECT order_id AS "orderId", email, cep, status, tracking_code AS "trackingCode"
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
