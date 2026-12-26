import "reflect-metadata";
import { Module } from "@nestjs/common";
import { consume, env, kafkaBus, openDb, serve } from "@shop/platform";
import { backfill } from "./application/index-products.ts";
import { catalogSource } from "./infrastructure/catalog-http.ts";
import { productIndex, purchaseLog, recommender, SCHEMA } from "./infrastructure/repository.ts";
import { recommendationEventHandlers } from "./presentation/events.ts";
import { RecommendationsController } from "./presentation/http.ts";

const db = await openDb(env("DATABASE_URL_RECOMMENDATION", "postgres://shop:shop@localhost:5432/recommendation"), SCHEMA);
const source = catalogSource(env("CATALOG_URL", "http://localhost:4002"), env("INTERNAL_TOKEN", "dev-internal-token"));

@Module({ controllers: [RecommendationsController], providers: [{ provide: "RECOMMENDER", useValue: recommender(db) }] })
class App {}

await consume(await kafkaBus(env("KAFKA_BROKERS", "localhost:9092")), "recommendation", db, recommendationEventHandlers(source, productIndex, purchaseLog));
// o catálogo pode subir depois: tenta até conseguir
const load = () => backfill(source, productIndex(db)).catch((e) => { console.error("carga inicial", e.message); setTimeout(load, 5000); });
load();
await serve(App, Number(process.env.PORT ?? 4010), { internal: true });
