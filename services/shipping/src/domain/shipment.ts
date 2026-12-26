export type ShipmentStatus = "waiting" | "ready" | "shipped" | "refunding" | "cancelled";

/** Para onde cada evento do pedido leva o envio, e a partir de qual estado. */
export const TRANSITIONS = {
  "order.paid": { from: "waiting", to: "ready" },
  "order.cancelled": { from: "waiting", to: "cancelled" },
  // segura o envio enquanto o reembolso está em andamento
  "order.refund_requested": { from: "ready", to: "refunding" },
  "order.refund_failed": { from: "refunding", to: "ready" },
  "order.refunded": { from: "refunding", to: "cancelled" },
} as const satisfies Record<string, { from: ShipmentStatus; to: ShipmentStatus }>;
