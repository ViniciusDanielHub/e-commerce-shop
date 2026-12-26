import { createHash, randomUUID } from "node:crypto";
import type { Card, Item } from "@shop/contracts";
import { AppError } from "@shop/contracts/errors";
import { sortItems, view } from "../domain/order.ts";
import type { OrderReader, OrderRepository, Prices, Quote } from "./ports.ts";

export type Checkout = { userId: string; email: string; key: string; items: Item[]; paymentToken: string; cep: string; shippingOption: string; shippingCents: number; card?: Card };

export async function createOrder(repo: OrderRepository, prices: Prices, quote: Quote, c: Checkout) {
  const { userId, email, key, items, paymentToken, cep, card, shippingOption } = c;
  const sorted = sortItems(items);
  const requestHash = createHash("sha256").update(JSON.stringify([cep, shippingOption, sorted.map((i) => [i.variantId, i.quantity])])).digest("hex");
  // repetição do mesmo pedido: devolve o que existe, mesmo que preço ou frete tenham mudado
  const existing = async (reader: OrderReader) => {
    const old = await reader.findByKey(userId, key);
    if (old && old.requestHash !== requestHash) throw new AppError("Idempotency-Key reutilizada com outro pedido", "conflict");
    return old && view(old);
  };
  const before = await existing(repo);
  if (before) return before;
  const price = await prices(sorted.map((i) => i.variantId)); // o preço nunca vem do cliente
  const itemsCents = sorted.reduce((sum, i) => {
    const p = price.get(i.variantId);
    if (p === undefined) throw new AppError("produto inexistente", "invalid");
    return sum + p * i.quantity;
  }, 0);
  const option = (await quote(cep, sorted)).find((o) => o.id === shippingOption);
  if (!option) throw new AppError("opção de frete indisponível", "invalid");
  if (option.priceCents !== c.shippingCents) throw new AppError("o valor do frete mudou, confira e tente de novo", "conflict");
  const shippingCents = option.priceCents;
  const totalCents = itemsCents + shippingCents;

  return repo.transaction(async (tx) => {
    const created = await tx.insert({ id: randomUUID(), userId, idempotencyKey: key, requestHash, status: "PENDING", items: sorted, totalCents, email, shippingCents, shippingService: option.name });
    if (created) {
      await tx.emit("order.created", { orderId: created.id, userId, email, cep, shippingService: option.name, items: sorted, totalCents, paymentToken, card });
      return view(created);
    }
    // clique duplo simultâneo: devolve o pedido que já existe
    return (await existing(tx))!;
  });
}
