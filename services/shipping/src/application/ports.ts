import type { Dimensions, EventMap, EventType, ShippingOption } from "@shop/contracts";
import type { ShipmentStatus } from "../domain/shipment.ts";

export type ParcelData = Dimensions & { id: string; priceCents: number };
export type Parcel = ParcelData & { quantity: number };
export type Rates = (cep: string, parcels: Parcel[]) => Promise<ShippingOption[]>;
export type Variants = (ids: string[]) => Promise<ParcelData[]>;

export type NewShipment = { orderId: string; email: string; cep: string; service: string };
export type Shipment = { orderId: string; email: string; cep: string; status: ShipmentStatus; service: string | null; trackingCode: string | null };

export interface ShipmentEvents {
  create(shipment: NewShipment): Promise<void>;
  transition(orderId: string, from: ShipmentStatus, to: ShipmentStatus): Promise<void>;
}

export interface ShipmentTx {
  /** Devolve o e-mail só se o envio estava pronto. */
  markShipped(orderId: string, trackingCode: string): Promise<string | undefined>;
  emit<K extends EventType>(type: K, data: EventMap[K]): Promise<void>;
}

export interface ShipmentRepository {
  transaction<T>(work: (tx: ShipmentTx) => Promise<T>): Promise<T>;
  listOpen(): Promise<Shipment[]>;
}
