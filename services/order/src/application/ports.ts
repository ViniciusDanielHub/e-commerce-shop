import type { EventMap, EventType, Item, ShippingOption } from "@shop/contracts";
import type { NewOrder, Order, Status } from "../domain/order.ts";

export type Prices = (ids: string[]) => Promise<Map<string, number>>;
export type Quote = (cep: string, items: Item[]) => Promise<ShippingOption[]>;

export interface OrderReader {
  findByKey(userId: string, key: string): Promise<Order | undefined>;
  findById(id: string): Promise<Order | undefined>;
  listRecent(limit: number): Promise<Order[]>;
}

export interface OrderTx extends OrderReader {
  /** `undefined` se já existir pedido com a mesma chave de idempotência. */
  insert(order: NewOrder): Promise<Order | undefined>;
  /** Só muda se o pedido ainda estiver no estado esperado. */
  transition(id: string, from: Status, to: Status, extra?: { refundFailed?: boolean }): Promise<Order | undefined>;
  /** Outbox: o evento é gravado na mesma transação. */
  emit<K extends EventType>(type: K, data: EventMap[K]): Promise<void>;
}

export interface OrderRepository extends OrderReader {
  transaction<T>(work: (tx: OrderTx) => Promise<T>): Promise<T>;
}

export interface Orchestrator {
  checkout(orderId: string, items: Item[]): Promise<void>;
  refund(orderId: string, restock: boolean): Promise<void>;
  paymentResult(orderId: string, status: "succeeded" | "failed"): Promise<void>;
}
