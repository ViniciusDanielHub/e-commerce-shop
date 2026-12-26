import "reflect-metadata";
import { Module } from "@nestjs/common";
import { env, kafkaBus, openDb, serve, startRelay } from "@shop/platform";
import { catalogRepository } from "./infrastructure/repository.ts";
import { SCHEMA } from "./infrastructure/schema.ts";
import { detectStorage } from "./infrastructure/storage.ts";
import { startGrpc } from "./presentation/grpc.ts";
import { AdminProductsController, InternalProductsController, InternalVariantsController, ProductsController, type CatalogDeps } from "./presentation/http.ts";

const MAX_IMAGE = 5 * 1024 * 1024;
const storage = detectStorage();
console.log(`imagens: ${storage?.name ?? "nenhum armazenamento configurado"}`);

const db = await openDb(env("DATABASE_URL_CATALOG", "postgres://shop:shop@localhost:5432/catalog"), SCHEMA);
const deps: CatalogDeps = { repo: catalogRepository(db), storage };

@Module({ controllers: [ProductsController, AdminProductsController, InternalVariantsController, InternalProductsController], providers: [{ provide: "DEPS", useValue: deps }] })
class App {}

startGrpc(deps.repo, env("CATALOG_GRPC_BIND", "0.0.0.0:50051"));
startRelay(db, await kafkaBus(env("KAFKA_BROKERS", "localhost:9092")));
await serve(App, Number(process.env.PORT ?? 4002), {
  internal: true,
  setup: async (f) => f.addContentTypeParser(/^image\//, { parseAs: "buffer", bodyLimit: MAX_IMAGE }, (_r, body, done) => done(null, body)),
});
