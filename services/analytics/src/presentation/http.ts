import { Controller, Get, Inject, Query } from "@nestjs/common";
import { z } from "zod";
import type { AnalyticsStore } from "../application/ports.ts";

@Controller("admin/analytics")
export class AnalyticsController {
  constructor(@Inject("STORE") private store: AnalyticsStore) {}

  @Get()
  report(@Query("days") days?: string) { return this.store.report(z.coerce.number().int().min(1).max(365).default(30).parse(days)); }
}
