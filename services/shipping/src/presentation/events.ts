import type { Handlers, Tx } from "@shop/platform";
import type { ShipmentEvents } from "../application/ports.ts";
import { TRANSITIONS } from "../domain/shipment.ts";

export function shippingEventHandlers(shipments: (tx: Tx) => ShipmentEvents): Handlers {
  const move = (event: keyof typeof TRANSITIONS) => (tx: Tx, { orderId }: { orderId: string }) =>
    shipments(tx).transition(orderId, TRANSITIONS[event].from, TRANSITIONS[event].to);
  return {
    "order.created": (tx, { orderId, email, cep, shippingService }) => shipments(tx).create({ orderId, email, cep, service: shippingService }),
    "order.paid": move("order.paid"),
    "order.cancelled": move("order.cancelled"),
    "order.refund_requested": move("order.refund_requested"),
    "order.refund_failed": move("order.refund_failed"),
    "order.refunded": move("order.refunded"),
  };
}
