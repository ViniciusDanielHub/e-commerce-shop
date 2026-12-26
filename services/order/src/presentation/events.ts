import type { Handlers } from "@shop/platform";
import type { Orchestrator } from "../application/ports.ts";

/** Os eventos apenas iniciam ou avisam os workflows. */
export const orderEventHandlers = (flows: Orchestrator): Handlers => ({
  "order.created": (_tx, d) => flows.checkout(d.orderId, d.items),
  "order.refund_requested": (_tx, d) => flows.refund(d.orderId, d.restock),
  "payment.succeeded": (_tx, d) => flows.paymentResult(d.orderId, "succeeded"),
  "payment.failed": (_tx, d) => flows.paymentResult(d.orderId, "failed"),
});
