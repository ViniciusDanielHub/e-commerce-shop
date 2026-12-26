import { Body, Controller, Get, Inject, Param, Put } from "@nestjs/common";
import { z } from "zod";
import { setStock } from "../application/admin.ts";
import type { InventoryRepository } from "../application/ports.ts";

@Controller("admin/stock")
export class StockController {
  constructor(@Inject("REPO") private repo: InventoryRepository) {}

  @Get()
  list() { return this.repo.list(); }

  @Put(":id")
  set(@Param("id") id: string, @Body() body: unknown) {
    const { onHand } = z.object({ onHand: z.int().min(0).max(1_000_000) }).parse(body);
    return setStock(this.repo, z.uuid().parse(id), onHand);
  }
}
