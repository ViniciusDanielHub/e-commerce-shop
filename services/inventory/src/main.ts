import "reflect-metadata";
import { Body, Controller, Get, HttpException, Inject, Module, Param, Put } from "@nestjs/common";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { consume, env, kafkaBus, openDb, serve, startRelay, type Db } from "@shop/platform";
import { handlers, SCHEMA } from "./domain.ts";

@Controller("admin/stock")
class Stock {
  constructor(@Inject("DB") private db: Db) {}

  @Get()
  async list() {
    return (await this.db.execute(sql`SELECT variant_id AS "variantId", on_hand AS "onHand", reserved FROM stock`)).rows;
  }

  @Put(":id")
  async set(@Param("id") id: string, @Body() body: unknown) {
    const { onHand } = z.object({ onHand: z.int().min(0).max(1_000_000) }).parse(body);
    // nunca abaixo do que já está reservado
    const r = await this.db.execute(sql`INSERT INTO stock (variant_id, on_hand) VALUES (${z.uuid().parse(id)}, ${onHand})
      ON CONFLICT (variant_id) DO UPDATE SET on_hand = excluded.on_hand WHERE stock.reserved <= excluded.on_hand`);
    if (!r.rowCount) throw new HttpException("há mais unidades reservadas que isso", 409);
    return { ok: true };
  }
}

const db = await openDb(env("DATABASE_URL_INVENTORY", "postgres://shop:shop@localhost:5432/inventory"), SCHEMA);

@Module({ controllers: [Stock], providers: [{ provide: "DB", useValue: db }] })
class App {}

const bus = await kafkaBus(env("KAFKA_BROKERS", "localhost:9092"));
await consume(bus, "inventory", db, handlers);
startRelay(db, bus);
await serve(App, Number(process.env.PORT ?? 4005), { internal: true });
