import "reflect-metadata";
import { Module } from "@nestjs/common";
import { Redis } from "ioredis";
import { TOPIC } from "@shop/contracts";
import { env, kafkaBus, serve } from "@shop/platform";
import { redisCartStore } from "./infrastructure/redis-store.ts";
import { onCartEvent } from "./presentation/events.ts";
import { CartController } from "./presentation/http.ts";

const store = redisCartStore(new Redis(env("REDIS_URL", "redis://localhost:6379")));

@Module({ controllers: [CartController], providers: [{ provide: "STORE", useValue: store }] })
class App {}

const bus = await kafkaBus(env("KAFKA_BROKERS", "localhost:9092"));
await bus.subscribe(`cart.${TOPIC}`, onCartEvent(store));
await serve(App, Number(process.env.PORT ?? 4003), { internal: true });
