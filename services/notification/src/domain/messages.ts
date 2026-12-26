export type Message = { to: string; subject: string; text: string; key: string };
type Order = { orderId: string; email: string };

export const paid = (d: Order): Message => ({ to: d.email, subject: "Pagamento confirmado", text: `Seu pedido ${d.orderId} foi pago.`, key: `paid_${d.orderId}` });
export const cancelled = (d: Order): Message => ({ to: d.email, subject: "Pedido cancelado", text: `Seu pedido ${d.orderId} foi cancelado.`, key: `cancelled_${d.orderId}` });
export const refunded = (d: Order): Message => ({ to: d.email, subject: "Reembolso confirmado", text: `O pagamento do pedido ${d.orderId} foi estornado. O prazo para aparecer depende do banco.`, key: `refunded_${d.orderId}` });
export const shipped = (d: Order & { trackingCode: string }): Message => ({ to: d.email, subject: "Pedido enviado", text: `Código de rastreio: ${d.trackingCode}`, key: `shipped_${d.orderId}` });
