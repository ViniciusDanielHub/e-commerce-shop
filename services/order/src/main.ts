import "reflect-metadata";
import { fileURLToPath } from "node:url";
import { Module } from "@nestjs/common";
import { consume, env, kafkaBus, openDb, serve, startRelay } from "@shop/platform";
import { runWorker, temporalClient } from "@shop/platform/temporal";
import { orderActivities } from "./application/activities.ts";
import { catalogPrices } from "./infrastructure/catalog-grpc.ts";
import { orderRepository, SCHEMA } from "./infrastructure/repository.ts";
import { shippingQuote } from "./infrastructure/shipping-http.ts";
import { temporalOrchestrator } from "./infrastructure/temporal/orchestrator.ts";
import { orderEventHandlers } from "./presentation/events.ts";
import { AdminOrdersController, OrdersController, type OrderDeps } from "./presentation/http.ts";

const db = await openDb(env("DATABASE_URL_ORDER", "postgres://shop:shop@localhost:5432/orders"), SCHEMA);
const bus = await kafkaBus(env("KAFKA_BROKERS", "localhost:9092"));
const deps: OrderDeps = {
  repo: orderRepository(db),
  prices: catalogPrices(env("CATALOG_GRPC_URL", "localhost:50051")),
  quote: shippingQuote(env("SHIPPING_URL", "http://localhost:4007"), env("INTERNAL_TOKEN", "dev-internal-token")),
};

@Module({ controllers: [OrdersController, AdminOrdersController], providers: [{ provide: "DEPS", useValue: deps }] })
class App {}

const flows = temporalOrchestrator(await temporalClient(), Number(env("ORDER_TIMEOUT_SECONDS", "900")));
await runWorker("order", orderActivities(deps.repo), fileURLToPath(new URL("./infrastructure/temporal/workflows.ts", import.meta.url)));
await consume(bus, "order", db, orderEventHandlers(flows), Infinity);
startRelay(db, bus);
await serve(App, Number(process.env.PORT ?? 4004), { internal: true });
