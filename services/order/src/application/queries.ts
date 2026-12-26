import { AppError } from "@shop/contracts/errors";
import { view } from "../domain/order.ts";
import type { OrderReader } from "./ports.ts";

export async function getOrder(repo: OrderReader, userId: string, id: string) {
  const o = await repo.findById(id);
  if (!o || o.userId !== userId) throw new AppError("pedido não encontrado", "not_found");
  return view(o);
}

export async function listOrders(repo: OrderReader) {
  return (await repo.listRecent(100)).map((o) => ({ ...view(o), email: o.email, createdAt: o.createdAt, refundFailed: o.refundFailed }));
}
