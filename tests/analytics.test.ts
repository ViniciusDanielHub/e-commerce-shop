import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { clickHouse } from "../services/analytics/src/infrastructure/clickhouse.ts";
import { onAnalyticsEvent } from "../services/analytics/src/presentation/events.ts";

// precisa de um ClickHouse: CLICKHOUSE_TEST_URL=http://localhost:8123 pnpm test
const url = process.env.CLICKHOUSE_TEST_URL;

describe.skipIf(!url)("analytics", () => {
  it("evento repetido conta uma vez; reembolso sai da receita", async () => {
    const store = clickHouse({ url: url!, user: "shop", password: "shop", database: `test_${randomUUID().replaceAll("-", "")}` });
    await store.migrate();
    const handle = onAnalyticsEvent(store);
    const variantId = randomUUID();
    const buy = async (orderId: string, totalCents: number) => {
      const created = { id: randomUUID(), type: "order.created" as const, data: { orderId, userId: "u", email: "a@x.com", cep: "01001000",
        shippingService: "", items: [{ variantId, quantity: 2 }], totalCents, paymentToken: "t" } };
      const paid = { id: randomUUID(), type: "order.paid" as const, data: { orderId, userId: "u", email: "a@x.com" } };
      for (const e of [created, created, paid, paid]) await handle(e);
    };
    const refunded = randomUUID();
    await buy(randomUUID(), 1000);
    await buy(refunded, 500);
    await handle({ id: randomUUID(), type: "order.refunded", data: { orderId: refunded, userId: "u", email: "a@x.com" } });

    const r = await store.report(30);
    expect(r.summary).toEqual({ orders: 2, paid: 2, cancelled: 0, refunded: 1, revenueCents: 1000 });
    expect(r.daily).toMatchObject([{ paid: 1, revenueCents: 1000 }]);
    expect(r.topVariants).toEqual([{ variantId, quantity: 2 }]);
  });
});
