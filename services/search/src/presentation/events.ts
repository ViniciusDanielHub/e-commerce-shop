import type { Event } from "@shop/contracts";
import type { indexSync } from "../application/index-sync.ts";

export const onSearchEvent = (sync: ReturnType<typeof indexSync>) => async (e: Event) => {
  if (e.type === "product.updated") sync.productUpdated();
  if (e.type === "product.deleted") sync.productDeleted(e.data.productId);
};
