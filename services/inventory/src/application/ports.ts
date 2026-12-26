import type { Item } from "@shop/contracts";
import type { ReservationStatus } from "../domain/stock.ts";

export type StockLevel = { variantId: string; onHand: number; reserved: number };

export interface InventoryTx {
  lockReservation(orderId: string): Promise<void>;
  reservationStatus(orderId: string): Promise<ReservationStatus | undefined>;
  /** Reserva tudo ou nada; `false` se faltar estoque. */
  reserveAll(items: Item[]): Promise<boolean>;
  saveReservation(orderId: string, items: Item[], status: ReservationStatus): Promise<void>;
  /** Devolve os itens só se a reserva estava em `from`. */
  moveReservation(orderId: string, from: ReservationStatus, to: ReservationStatus): Promise<Item[]>;
  adjustStock(variantId: string, reservedDelta: number, onHandDelta: number): Promise<void>;
}

export interface InventoryRepository {
  transaction<T>(work: (tx: InventoryTx) => Promise<T>): Promise<T>;
  list(): Promise<StockLevel[]>;
  /** `false` se o novo saldo ficar abaixo do reservado. */
  setOnHand(variantId: string, onHand: number): Promise<boolean>;
}
