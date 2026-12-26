import { Controller, Get, Inject, Query } from "@nestjs/common";
import { AppError } from "@shop/contracts/errors";
import type { SearchIndex } from "../application/ports.ts";

@Controller("search")
export class SearchController {
  constructor(@Inject("INDEX") private index: SearchIndex) {}

  @Get()
  async search(@Query("q") q = "") {
    try {
      return await this.index.search(String(q).slice(0, 100));
    } catch {
      throw new AppError("busca indisponível", "unavailable");
    }
  }
}
