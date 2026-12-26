import type { OrderActivities } from "@shop/contracts";
import type { Status } from "../domain/order.ts";
import type { OrderRepository } from "./ports.ts";

/** Repetir uma atividade não tem efeito: a transição exige o estado de origem. */
export function orderActivities(repo: OrderRepository): OrderActivities {
  const finish = (orderId: string, from: Status, to: Status, event: "order.paid" | "order.cancelled" | "order.refunded") =>
    repo.transaction(async (tx) => {
      const o = await tx.transition(orderId, from, to);
      if (o) await tx.emit(event, { orderId, userId: o.userId, email: o.email });
    });
  return {
    markPaid: (id) => finish(id, "PENDING", "PAID", "order.paid"),
    cancelOrder: (id) => finish(id, "PENDING", "CANCELLED", "order.cancelled"),
    completeRefund: (id) => finish(id, "REFUNDING", "REFUNDED", "order.refunded"),
    failRefund: (orderId) => repo.transaction(async (tx) => {
      if (await tx.transition(orderId, "REFUNDING", "PAID", { refundFailed: true }))
        await tx.emit("order.refund_failed", { orderId });
    }),
  };
}
