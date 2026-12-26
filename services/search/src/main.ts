import "reflect-metadata";
import { Module } from "@nestjs/common";
import { TOPIC } from "@shop/contracts";
import { env, kafkaBus, serve } from "@shop/platform";
import { indexSync } from "./application/index-sync.ts";
import { catalogProducts } from "./infrastructure/catalog-http.ts";
import { openSearch } from "./infrastructure/opensearch.ts";
import { onSearchEvent } from "./presentation/events.ts";
import { SearchController } from "./presentation/http.ts";

const index = openSearch(env("OPENSEARCH_URL", "http://localhost:9200"));
const sync = indexSync(catalogProducts(env("CATALOG_URL", "http://localhost:4002"), env("INTERNAL_TOKEN", "dev-internal-token")), index);

@Module({ controllers: [SearchController], providers: [{ provide: "INDEX", useValue: index }] })
class App {}

const bus = await kafkaBus(env("KAFKA_BROKERS", "localhost:9092"));
await bus.subscribe(`search.${TOPIC}`, onSearchEvent(sync));
setInterval(() => sync.run(), 5000);
await serve(App, Number(process.env.PORT ?? 4009), { internal: true });
