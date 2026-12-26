import type { Handlers } from "@shop/platform";

export type Send = (to: string, subject: string, text: string, key: string) => Promise<void>;

export const handlers = (send: Send): Handlers => ({
  "order.paid": (_tx, d) => send(d.email, "Pagamento confirmado", `Seu pedido ${d.orderId} foi pago.`, `paid_${d.orderId}`),
  "order.cancelled": (_tx, d) => send(d.email, "Pedido cancelado", `Seu pedido ${d.orderId} foi cancelado.`, `cancelled_${d.orderId}`),
  "shipment.shipped": (_tx, d) => send(d.email, "Pedido enviado", `Código de rastreio: ${d.trackingCode}`, `shipped_${d.orderId}`),
});
