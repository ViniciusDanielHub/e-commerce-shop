import type { Event } from "@shop/contracts";
import type { AnalyticsStore } from "../application/ports.ts";

/** Só números e ids: e-mail, CEP e dados de pagamento não vão para o analytics. */
export const onAnalyticsEvent = (store: AnalyticsStore) => async (e: Event) => {
  switch (e.type) {
    case "order.created":
      await store.recordLines(e.data.orderId, e.data.items);
      return store.record(e.data.orderId, "created", e.data.totalCents);
    case "order.paid": return store.record(e.data.orderId, "paid");
    case "order.cancelled": return store.record(e.data.orderId, "cancelled");
    case "order.refunded": return store.record(e.data.orderId, "refunded");
  }
};
