import "reflect-metadata";
import { Module } from "@nestjs/common";
import { env, openDb, serve } from "@shop/platform";
import { runWorker } from "@shop/platform/temporal";
import { inventoryActivities } from "./application/activities.ts";
import { inventoryRepository, SCHEMA } from "./infrastructure/repository.ts";
import { StockController } from "./presentation/http.ts";

const repo = inventoryRepository(await openDb(env("DATABASE_URL_INVENTORY", "postgres://shop:shop@localhost:5432/inventory"), SCHEMA));

@Module({ controllers: [StockController], providers: [{ provide: "REPO", useValue: repo }] })
class App {}

await runWorker("inventory", inventoryActivities(repo));
await serve(App, Number(process.env.PORT ?? 4005), { internal: true });
