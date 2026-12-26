import { z } from "zod";
import { fileURLToPath } from "node:url";

export const CATALOG_PROTO = fileURLToPath(new URL("../proto/catalog.proto", import.meta.url));

export const Item = z.object({ variantId: z.uuid(), quantity: z.int().min(1).max(99) });
export type Item = z.infer<typeof Item>;

/** Dados que o Mercado Pago pede além do token. Número e CVV nunca passam pelo nosso servidor. */
export const Card = z.object({
  method: z.string().max(40), installments: z.int().min(1).max(12), issuerId: z.string().max(20).optional(),
  docType: z.string().max(10).optional(), docNumber: z.string().max(20).optional(),
});
export type Card = z.infer<typeof Card>;

export const CheckoutBody = z.object({
  items: z.array(Item).min(1).max(50)
    .refine((i) => new Set(i.map((x) => x.variantId)).size === i.length, "item repetido"),
  paymentToken: z.string().min(1).max(200),
  card: Card.optional(),
  cep: z.string().regex(/^\d{8}$/, "CEP com 8 dígitos"),
  shippingOption: z.string().min(1).max(40),
  /** O valor que o cliente viu. O servidor recalcula e recusa se tiver mudado. */
  shippingCents: z.int().min(0),
});

export const QuoteBody = CheckoutBody.pick({ cep: true, items: true });
export type ShippingOption = { id: string; name: string; priceCents: number; days: number };
/** Peso e medidas da embalagem de uma variação, para a cotação do frete. */
export type Dimensions = { weightGrams: number; widthCm: number; heightCm: number; lengthCm: number };

export const ProductBody = z.object({
  slug: z.string().regex(/^[a-z0-9-]{2,80}$/),
  name: z.string().min(2).max(120),
  description: z.string().max(2000),
  variants: z.array(z.object({ id: z.uuid().optional(), name: z.string().min(1).max(60), priceCents: z.int().positive().max(100_000_000),
    weightGrams: z.int().min(1).max(30_000).optional(), widthCm: z.int().min(1).max(100).optional(),
    heightCm: z.int().min(1).max(100).optional(), lengthCm: z.int().min(1).max(100).optional(),
  })).min(1).max(30),
});

/** Todos os eventos vão num tópico só, com chave = orderId (ou productId), para manter a ordem. */
export const TOPIC = "commerce.events";

export type EventMap = {
  "order.created": { orderId: string; userId: string; email: string; cep: string; shippingService: string; items: Item[]; totalCents: number; paymentToken: string; card?: Card };
  "order.paid": { orderId: string; userId: string; email: string };
  "order.cancelled": { orderId: string; userId: string; email: string };
  "order.refund_requested": { orderId: string; restock: boolean };
  "order.refunded": { orderId: string; userId: string; email: string };
  "order.refund_failed": { orderId: string };
  "shipment.shipped": { orderId: string; email: string; trackingCode: string };
  "product.updated": { productId: string };
  "product.deleted": { productId: string };
  "payment.succeeded": { orderId: string };
  "payment.failed": { orderId: string; reason: string };
};
export type EventType = keyof EventMap;
export type Event = { [K in EventType]: { id: string; type: K; data: EventMap[K] } }[EventType];

/* ---- Temporal: cada serviço executa as suas atividades na própria fila ---- */
export type Outcome = "succeeded" | "failed" | "pending";
export type OrderActivities = {
  markPaid(orderId: string): Promise<void>;
  cancelOrder(orderId: string): Promise<void>;
  completeRefund(orderId: string): Promise<void>;
  failRefund(orderId: string): Promise<void>;
};
export type InventoryActivities = {
  reserveStock(orderId: string, items: Item[]): Promise<boolean>;
  commitStock(orderId: string): Promise<void>;
  releaseStock(orderId: string): Promise<void>;
  restock(orderId: string): Promise<void>;
};
export type PaymentActivities = {
  chargeOrder(orderId: string): Promise<Outcome>;
  expireCharge(orderId: string): Promise<Outcome>;
  refundCharge(orderId: string): Promise<Outcome>;
};
