import "reflect-metadata";
import { Module } from "@nestjs/common";
import { consume, env, kafkaBus, openDb, serve, startRelay } from "@shop/platform";
import { createQuote } from "./application/quote.ts";
import { catalogVariants } from "./infrastructure/catalog-http.ts";
import { ratesFromEnv } from "./infrastructure/rates.ts";
import { SCHEMA, shipmentEvents, shipmentRepository } from "./infrastructure/repository.ts";
import { shippingEventHandlers } from "./presentation/events.ts";
import { ShippingController, type ShippingDeps } from "./presentation/http.ts";

const provider = ratesFromEnv();
console.log(`frete: ${provider.name}`);

const db = await openDb(env("DATABASE_URL_SHIPPING", "postgres://shop:shop@localhost:5432/shipping"), SCHEMA);
const bus = await kafkaBus(env("KAFKA_BROKERS", "localhost:9092"));
const variants = catalogVariants(env("CATALOG_URL", "http://localhost:4002"), env("INTERNAL_TOKEN", "dev-internal-token"));
const deps: ShippingDeps = { repo: shipmentRepository(db), quote: createQuote(variants, provider.rates) };

@Module({ controllers: [ShippingController], providers: [{ provide: "DEPS", useValue: deps }] })
class App {}

await consume(bus, "shipping", db, shippingEventHandlers(shipmentEvents));
startRelay(db, bus);
await serve(App, Number(process.env.PORT ?? 4007), { internal: true });
