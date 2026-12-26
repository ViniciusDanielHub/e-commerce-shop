import type { Handlers, Tx } from "@shop/platform";
import { refreshProduct } from "../application/index-products.ts";
import type { CatalogSource, ProductIndex, PurchaseLog } from "../application/ports.ts";

export const recommendationEventHandlers = (source: CatalogSource, index: (tx: Tx) => ProductIndex, log: (tx: Tx) => PurchaseLog): Handlers => ({
  "product.updated": (tx, d) => refreshProduct(source, index(tx), d.productId),
  "product.deleted": (tx, d) => index(tx).remove(d.productId),
  "order.created": (tx, d) => log(tx).created(d.orderId, d.items.map((i) => i.variantId)),
  "order.paid": (tx, d) => log(tx).setPaid(d.orderId, true),
  "order.refunded": (tx, d) => log(tx).setPaid(d.orderId, false),
});
