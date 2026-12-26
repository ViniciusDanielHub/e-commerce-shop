import "reflect-metadata";
import grpc from "@grpc/grpc-js";
import loader from "@grpc/proto-loader";
import { Body, Controller, Get, Headers, Inject, Module, NotFoundException, Param, Post } from "@nestjs/common";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { fileURLToPath } from "node:url";
import { runWorker, temporalClient } from "@shop/platform/temporal";
import { temporalOrchestrator } from "./orchestrator.ts";
import { CATALOG_PROTO, CheckoutBody, type ShippingOption } from "@shop/contracts";
import { consume, env, kafkaBus, openDb, serve, startRelay, type Db } from "@shop/platform";
import { activities, CheckoutError, createOrder, handlers, orders, requestRefund, SCHEMA, view, type Prices, type Quote } from "./domain.ts";

const proto = grpc.loadPackageDefinition(loader.loadSync(CATALOG_PROTO, { keepCase: true })) as any;
const catalog = new proto.catalog.Catalog(env("CATALOG_GRPC_URL", "localhost:50051"), grpc.credentials.createInsecure());
const prices: Prices = (ids) =>
  new Promise((ok, fail) => catalog.GetVariants({ ids }, { deadline: Date.now() + 3000 }, (e: Error | null, r: any) =>
    e ? fail(e) : ok(new Map((r.variants ?? []).map((v: any) => [v.id, v.price_cents])))));

const quote: Quote = async (cep, items) => {
  const res = await fetch(`${env("SHIPPING_URL", "http://localhost:4007")}/shipping/quote`, {
    method: "POST", body: JSON.stringify({ cep, items }), signal: AbortSignal.timeout(9000),
    headers: { "content-type": "application/json", "x-internal-token": env("INTERNAL_TOKEN", "dev-internal-token") },
  });
  if (!res.ok) throw new CheckoutError(((await res.json()) as { message: string }).message, res.status);
  return ((await res.json()) as { options: ShippingOption[] }).options;
};

@Controller("admin/orders")
class AdminOrders {
  constructor(@Inject("DB") private db: Db) {}
  @Get()
  async list() {
    const rows = await this.db.select().from(orders).orderBy(desc(orders.createdAt)).limit(100);
    return rows.map((o) => ({ ...view(o), email: o.email, createdAt: o.createdAt, refundFailed: o.refundFailed }));
  }

  @Post(":id/refund")
  refund(@Param("id") id: string, @Body() body: unknown) {
    const { restock } = z.object({ restock: z.boolean().default(false) }).parse(body ?? {});
    return requestRefund(this.db, z.uuid().parse(id), restock);
  }
}

@Controller("orders")
class Orders {
  constructor(@Inject("DB") private db: Db) {}

  @Post()
  create(@Headers("x-user-id") user: string, @Headers("x-user-email") email: string, @Headers("idempotency-key") key: string, @Body() body: unknown) {
    return createOrder(this.db, prices, quote, {
      ...CheckoutBody.parse(body), userId: z.string().min(1).parse(user), email: z.email().parse(email),
      key: z.string().min(8).max(100).parse(key),
    });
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

@Module({ controllers: [Orders, AdminOrders], providers: [{ provide: "DB", useValue: db }] })
class App {}

const flows = temporalOrchestrator(await temporalClient(), Number(env("ORDER_TIMEOUT_SECONDS", "900")));
await runWorker("order", activities(db), fileURLToPath(new URL("./workflows.ts", import.meta.url)));
await consume(bus, "order", db, handlers(flows), Infinity);
startRelay(db, bus);
await serve(App, Number(process.env.PORT ?? 4004), { internal: true });
