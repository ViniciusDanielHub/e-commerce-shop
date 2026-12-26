import type { Card, Outcome } from "@shop/contracts";

export type Payment = {
  orderId: string; status: Outcome | "created"; amountCents: number; token: string; userId: string; email: string;
  card: Card | null; providerRef: string; refundRef: string | null; refundStatus: string | null; refundAttempt: number;
};
