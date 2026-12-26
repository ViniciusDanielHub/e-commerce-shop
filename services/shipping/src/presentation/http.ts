import { Body, Controller, Get, HttpCode, Inject, Param, Post } from "@nestjs/common";
import { z } from "zod";
import { QuoteBody } from "@shop/contracts";
import type { ShipmentRepository } from "../application/ports.ts";
import type { createQuote } from "../application/quote.ts";
import { ship } from "../application/ship.ts";

export type ShippingDeps = { repo: ShipmentRepository; quote: ReturnType<typeof createQuote> };

@Controller()
export class ShippingController {
  constructor(@Inject("DEPS") private deps: ShippingDeps) {}

  @Post("shipping/quote")
  @HttpCode(200)
  quote(@Body() body: unknown) {
    const { cep, items } = QuoteBody.parse(body);
    return this.deps.quote(cep, items);
  }

  @Get("admin/shipments")
  list() { return this.deps.repo.listOpen(); }

  @Post("admin/shipments/:id/ship")
  ship(@Param("id") id: string, @Body() body: unknown) {
    const orderId = z.uuid().parse(id);
    const { trackingCode } = z.object({ trackingCode: z.string().min(3).max(60) }).parse(body);
    return ship(this.deps.repo, orderId, trackingCode);
  }
}
