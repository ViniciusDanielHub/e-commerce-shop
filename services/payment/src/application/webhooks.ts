import { AppError } from "@shop/contracts/errors";
import type { PaymentRepository } from "./ports.ts";

/** Webhook repetido não tem efeito: o id é gravado junto com a mudança. */
export async function applyWebhook(repo: PaymentRepository, id: string, ref: string, status: "succeeded" | "failed") {
  await repo.transaction(async (tx) => {
    if (!(await tx.registerWebhook(id))) return;
    const p = await tx.lockByRef(ref);
    // chegou antes de gravarmos a cobrança: erro faz o provedor reenviar
    if (!p) throw new AppError("pagamento ainda não registrado", "unavailable");
    if (p.status !== "pending") return;
    await tx.settle(ref, status);
    if (status === "succeeded") await tx.emit("payment.succeeded", { orderId: p.orderId });
    else await tx.emit("payment.failed", { orderId: p.orderId, reason: "recusado" });
  });
}
