import { Controller, Get, Inject, Param } from "@nestjs/common";
import { z } from "zod";
import type { Recommender } from "../application/ports.ts";

@Controller("products")
export class RecommendationsController {
  constructor(@Inject("RECOMMENDER") private recommender: Recommender) {}

  @Get(":id/recommendations")
  list(@Param("id") id: string) { return this.recommender.related(z.uuid().parse(id), 4); }
}
