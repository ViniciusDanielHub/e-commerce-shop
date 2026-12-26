import type { Redis } from "ioredis";
import type { CartStore } from "../application/cart.ts";

const key = (user: string) => `cart:${user}`;
const TTL = 60 * 60 * 24 * 30;

export const redisCartStore = (redis: Redis): CartStore => ({
  async items(user) {
    return Object.entries(await redis.hgetall(key(user))).map(([variantId, q]) => ({ variantId, quantity: Number(q) }));
  },
  async put(user, { variantId, quantity }) {
    await redis.multi().hset(key(user), variantId, quantity).expire(key(user), TTL).exec();
  },
  async remove(user, variantId) { await redis.hdel(key(user), variantId); },
  async clear(user) { await redis.del(key(user)); },
});
