import { z } from "zod";
import { fileURLToPath } from "node:url";

export const CATALOG_PROTO = fileURLToPath(new URL("../proto/catalog.proto", import.meta.url));

export const Item = z.object({ variantId: z.uuid(), quantity: z.int().min(1).max(99) });
export type Item = z.infer<typeof Item>;

export const CheckoutBody = z.object({
  items: z.array(Item).min(1).max(50)
    .refine((i) => new Set(i.map((x) => x.variantId)).size === i.length, "item repetido"),
  paymentToken: z.string().min(1).max(200),
});

/** Todos os eventos vão num tópico só, com chave = orderId, para manter a ordem por pedido. */
export const TOPIC = "commerce.events";

export type EventMap = {
  "order.created": { orderId: string; userId: string; items: Item[]; totalCents: number; paymentToken: string };
  "order.paid": { orderId: string; userId: string };
  "stock.reserved": { orderId: string };
  "stock.rejected": { orderId: string };
  "payment.succeeded": { orderId: string };
  "payment.failed": { orderId: string; reason: string };
};
export type EventType = keyof EventMap;
export type Event = { [K in EventType]: { id: string; type: K; data: EventMap[K] } }[EventType];
