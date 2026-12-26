/** Carrinho contra um Valkey de verdade (Testcontainers). */
import { Redis } from "ioredis";
import { GenericContainer, Wait, type StartedTestContainer } from "testcontainers";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { redisCartStore } from "../../services/cart/src/infrastructure/redis-store.ts";

let container: StartedTestContainer;
let redis: Redis;

beforeAll(async () => {
  container = await new GenericContainer("valkey/valkey:8").withExposedPorts(6379).withWaitStrategy(Wait.forListeningPorts()).start();
  redis = new Redis(container.getMappedPort(6379), container.getHost());
});
afterAll(async () => {
  redis?.disconnect();
  await container?.stop();
});

describe("carrinho no Redis", () => {
  it("grava, altera, remove e expira", async () => {
    const store = redisCartStore(redis);
    await store.put("u1", { variantId: "a", quantity: 1 });
    await store.put("u1", { variantId: "a", quantity: 3 });
    await store.put("u1", { variantId: "b", quantity: 2 });
    expect(await store.items("u1")).toEqual([{ variantId: "a", quantity: 3 }, { variantId: "b", quantity: 2 }]);
    expect(await redis.ttl("cart:u1")).toBeGreaterThan(29 * 86_400);
    await store.remove("u1", "a");
    expect(await store.items("u1")).toEqual([{ variantId: "b", quantity: 2 }]);
    await store.clear("u1");
    expect(await store.items("u1")).toEqual([]);
  });
});
