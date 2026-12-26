import type { InventoryActivities } from "@shop/contracts";
import { lockOrder, MOVEMENTS } from "../domain/stock.ts";
import type { InventoryRepository } from "./ports.ts";

export function inventoryActivities(repo: InventoryRepository): InventoryActivities {
  const move = (orderId: string, m: (typeof MOVEMENTS)[keyof typeof MOVEMENTS]) =>
    repo.transaction(async (tx) => {
      for (const i of await tx.moveReservation(orderId, m.from, m.to))
        await tx.adjustStock(i.variantId, m.reserved * i.quantity, m.onHand * i.quantity);
    });
  return {
    reserveStock: (orderId, items) => repo.transaction(async (tx) => {
      await tx.lockReservation(orderId);
      const previous = await tx.reservationStatus(orderId);
      if (previous) return previous !== "rejected"; // atividade repetida
      const ok = await tx.reserveAll(lockOrder(items));
      await tx.saveReservation(orderId, items, ok ? "held" : "rejected");
      return ok;
    }),
    commitStock: (id) => move(id, MOVEMENTS.commit),
    releaseStock: (id) => move(id, MOVEMENTS.release),
    restock: (id) => move(id, MOVEMENTS.restock),
  };
}
