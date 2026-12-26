import { Module } from "@nestjs/common";
import { consume, env, kafkaBus, openDb, serve, startRelay } from "@shop/platform";
import { handlers, SCHEMA } from "./domain.ts";

@Module({})
class App {}

const db = await openDb(env("DATABASE_URL_INVENTORY", "postgres://shop:shop@localhost:5432/inventory"), SCHEMA);
const bus = await kafkaBus(env("KAFKA_BROKERS", "localhost:9092"));
await consume(bus, "inventory", db, handlers);
startRelay(db, bus);
await serve(App, Number(process.env.PORT ?? 4005), { internal: true });
