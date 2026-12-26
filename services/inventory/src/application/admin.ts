import { AppError } from "@shop/contracts/errors";
import type { InventoryRepository } from "./ports.ts";

export async function setStock(repo: InventoryRepository, variantId: string, onHand: number) {
  if (!(await repo.setOnHand(variantId, onHand))) throw new AppError("há mais unidades reservadas que isso", "conflict");
  return { ok: true };
}
