import { AppError } from "@shop/contracts/errors";
import { view } from "../domain/order.ts";
import type { OrderRepository } from "./ports.ts";

/** Reembolso total de um pedido pago. Pedir de novo enquanto está em andamento não faz nada. */
export function requestRefund(repo: OrderRepository, orderId: string, restock: boolean) {
  return repo.transaction(async (tx) => {
    const o = await tx.transition(orderId, "PAID", "REFUNDING", { refundFailed: false });
    if (o) {
      await tx.emit("order.refund_requested", { orderId, restock });
      return view(o);
    }
    const current = await tx.findById(orderId);
    if (!current) throw new AppError("pedido não encontrado", "not_found");
    if (current.status !== "REFUNDING" && current.status !== "REFUNDED")
      throw new AppError("só pedidos pagos podem ser reembolsados", "conflict");
    return view(current);
  });
}
