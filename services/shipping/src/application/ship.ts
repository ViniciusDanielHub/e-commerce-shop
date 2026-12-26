import { AppError } from "@shop/contracts/errors";
import type { ShipmentRepository } from "./ports.ts";

export async function ship(repo: ShipmentRepository, orderId: string, trackingCode: string) {
  await repo.transaction(async (tx) => {
    const email = await tx.markShipped(orderId, trackingCode);
    if (email === undefined) throw new AppError("envio não está pronto", "conflict");
    await tx.emit("shipment.shipped", { orderId, email, trackingCode });
  });
  return { ok: true };
}
