import "reflect-metadata";
import grpc from "@grpc/grpc-js";
import loader from "@grpc/proto-loader";
import { Body, Controller, Get, Headers, Inject, Module, NotFoundException, Param, Post } from "@nestjs/common";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { CATALOG_PROTO, CheckoutBody } from "@shop/contracts";
import { consume, env, kafkaBus, openDb, serve, startRelay, type Db } from "@shop/platform";
import { createOrder, handlers, orders, SCHEMA, view, type Prices } from "./domain.ts";

const proto = grpc.loadPackageDefinition(loader.loadSync(CATALOG_PROTO, { keepCase: true })) as any;
const catalog = new proto.catalog.Catalog(env("CATALOG_GRPC_URL", "localhost:50051"), grpc.credentials.createInsecure());
const prices: Prices = (ids) =>
  new Promise((ok, fail) => catalog.GetVariants({ ids }, { deadline: Date.now() + 3000 }, (e: Error | null, r: any) =>
    e ? fail(e) : ok(new Map((r.variants ?? []).map((v: any) => [v.id, v.price_cents])))));

@Controller("orders")
class Orders {
  constructor(@Inject("DB") private db: Db) {}

  @Post()
  create(@Headers("x-user-id") user: string, @Headers("idempotency-key") key: string, @Body() body: unknown) {
    const { items, paymentToken } = CheckoutBody.parse(body);
    return createOrder(this.db, prices, z.string().min(1).parse(user), z.string().min(8).max(100).parse(key), items, paymentToken);
  }

  @Get(":id")
  async one(@Headers("x-user-id") user: string, @Param("id") id: string) {
    const [o] = await this.db.select().from(orders).where(and(eq(orders.id, z.uuid().parse(id)), eq(orders.userId, user)));
    if (!o) throw new NotFoundException("pedido não encontrado");
    return view(o);
  }
}

const db = await openDb(env("DATABASE_URL_ORDER", "postgres://shop:shop@localhost:5432/orders"), SCHEMA);
const bus = await kafkaBus(env("KAFKA_BROKERS", "localhost:9092"));

@Module({ controllers: [Orders], providers: [{ provide: "DB", useValue: db }] })
class App {}

await consume(bus, "order", db, handlers);
startRelay(db, bus);
await serve(App, Number(process.env.PORT ?? 4004), { internal: true });
