import type { Item } from "@shop/contracts";

export type Status = "PENDING" | "PAID" | "CANCELLED" | "REFUNDING" | "REFUNDED";

export type Order = {
  id: string; userId: string; email: string; idempotencyKey: string; requestHash: string; status: Status;
  items: Item[]; totalCents: number; shippingCents: number; shippingService: string; refundFailed: boolean; createdAt: Date;
};
export type NewOrder = Omit<Order, "refundFailed" | "createdAt">;

export const view = ({ id, status, items, totalCents, shippingCents, shippingService }: NewOrder) =>
  ({ id, status, items, totalCents, shippingCents, shippingService });

export const sortItems = (items: Item[]) => [...items].sort((a, b) => a.variantId.localeCompare(b.variantId));
