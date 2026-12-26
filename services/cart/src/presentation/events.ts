import type { Event } from "@shop/contracts";
import type { CartStore } from "../application/cart.ts";

/** Apagar o carrinho já é idempotente, não precisa de inbox. */
export const onCartEvent = (store: CartStore) => async (e: Event) => {
  if (e.type === "order.paid") await store.clear(e.data.userId);
};
