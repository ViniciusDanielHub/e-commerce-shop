import { Body, Controller, Get, Headers, Inject, Param, Post } from "@nestjs/common";
import { z } from "zod";
import { CheckoutBody } from "@shop/contracts";
import { createOrder } from "../application/create-order.ts";
import type { OrderRepository, Prices, Quote } from "../application/ports.ts";
import { getOrder, listOrders } from "../application/queries.ts";
import { requestRefund } from "../application/refunds.ts";

export type OrderDeps = { repo: OrderRepository; prices: Prices; quote: Quote };

@Controller("admin/orders")
export class AdminOrdersController {
  constructor(@Inject("DEPS") private deps: OrderDeps) {}

  @Get()
  list() { return listOrders(this.deps.repo); }

  @Post(":id/refund")
  refund(@Param("id") id: string, @Body() body: unknown) {
    const { restock } = z.object({ restock: z.boolean().default(false) }).parse(body ?? {});
    return requestRefund(this.deps.repo, z.uuid().parse(id), restock);
  }
}

@Controller("orders")
export class OrdersController {
  constructor(@Inject("DEPS") private deps: OrderDeps) {}

  @Post()
  create(@Headers("x-user-id") user: string, @Headers("x-user-email") email: string, @Headers("idempotency-key") key: string, @Body() body: unknown) {
    const { repo, prices, quote } = this.deps;
    return createOrder(repo, prices, quote, {
      ...CheckoutBody.parse(body), userId: z.string().min(1).parse(user), email: z.email().parse(email),
      key: z.string().min(8).max(100).parse(key),
    });
  }

  @Get(":id")
  one(@Headers("x-user-id") user: string, @Param("id") id: string) {
    return getOrder(this.deps.repo, user, z.uuid().parse(id));
  }
}
