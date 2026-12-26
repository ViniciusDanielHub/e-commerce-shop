export type OrderEventType = "created" | "paid" | "cancelled" | "refunded";
export type OrderLine = { variantId: string; quantity: number };
export type Report = {
  summary: { orders: number; paid: number; cancelled: number; refunded: number; revenueCents: number };
  daily: { day: string; paid: number; revenueCents: number }[];
  topVariants: { variantId: string; quantity: number }[];
};
