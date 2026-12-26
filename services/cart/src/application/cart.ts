import type { CartItem } from "../domain/cart.ts";

export interface CartStore {
  items(userId: string): Promise<CartItem[]>;
  put(userId: string, item: CartItem): Promise<void>;
  remove(userId: string, variantId: string): Promise<void>;
  clear(userId: string): Promise<void>;
}

/** Define a quantidade (0 remove); repetir a chamada não soma duas vezes. */
export async function setItem(store: CartStore, userId: string, item: CartItem) {
  if (item.quantity) await store.put(userId, item);
  else await store.remove(userId, item.variantId);
  return store.items(userId);
}
