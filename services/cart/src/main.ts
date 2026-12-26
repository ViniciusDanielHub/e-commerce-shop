import "reflect-metadata";
import { Body, Controller, Get, Headers, Inject, Module, Put } from "@nestjs/common";
import { Redis } from "ioredis";
import { z } from "zod";
import { TOPIC } from "@shop/contracts";
import { env, kafkaBus, serve } from "@shop/platform";

const Body_ = z.object({ variantId: z.uuid(), quantity: z.int().min(0).max(99) });
const key = (user: string) => `cart:${z.string().min(1).parse(user)}`;
const TTL = 60 * 60 * 24 * 30;

@Controller("cart")
class Cart {
  constructor(@Inject("REDIS") private redis: Redis) {}

  @Get()
  async get(@Headers("x-user-id") user: string) {
    const h = await this.redis.hgetall(key(user));
    return Object.entries(h).map(([variantId, q]) => ({ variantId, quantity: Number(q) }));
  }

  @Put("items") // define a quantidade (0 remove); repetir a chamada não soma duas vezes
  async set(@Headers("x-user-id") user: string, @Body() body: unknown) {
    const { variantId, quantity } = Body_.parse(body);
    if (quantity) await this.redis.multi().hset(key(user), variantId, quantity).expire(key(user), TTL).exec();
    else await this.redis.hdel(key(user), variantId);
    return this.get(user);
  }
}

const redis = new Redis(env("REDIS_URL", "redis://localhost:6379"));

@Module({ controllers: [Cart], providers: [{ provide: "REDIS", useValue: redis }] })
class App {}

const bus = await kafkaBus(env("KAFKA_BROKERS", "localhost:9092"));
// apagar o carrinho já é idempotente, não precisa de inbox
await bus.subscribe(`cart.${TOPIC}`, async (e) => { if (e.type === "order.paid") await redis.del(key(e.data.userId)); });
await serve(App, Number(process.env.PORT ?? 4003), { internal: true });
