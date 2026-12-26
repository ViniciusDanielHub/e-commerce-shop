import type { Item } from "@shop/contracts";

export type ReservationStatus = "held" | "rejected" | "committed" | "released" | "returned";

/** Ordem fixa evita deadlock entre pedidos concorrentes. */
export const lockOrder = (items: Item[]) => [...items].sort((a, b) => a.variantId.localeCompare(b.variantId));

/** Sinal (-1, 0, 1) que cada movimento aplica à quantidade de cada item. */
export const MOVEMENTS = {
  commit: { from: "held", to: "committed", reserved: -1, onHand: -1 },
  release: { from: "held", to: "released", reserved: -1, onHand: 0 },
  restock: { from: "committed", to: "returned", reserved: 0, onHand: 1 },
} as const;
