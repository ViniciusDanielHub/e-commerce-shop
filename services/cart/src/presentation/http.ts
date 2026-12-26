import { Body, Controller, Get, Headers, Inject, Put } from "@nestjs/common";
import { z } from "zod";
import { setItem, type CartStore } from "../application/cart.ts";

const ItemBody = z.object({ variantId: z.uuid(), quantity: z.int().min(0).max(99) });
const userId = (header: unknown) => z.string().min(1).parse(header);

@Controller("cart")
export class CartController {
  constructor(@Inject("STORE") private store: CartStore) {}

  @Get()
  get(@Headers("x-user-id") user: string) { return this.store.items(userId(user)); }

  @Put("items")
  set(@Headers("x-user-id") user: string, @Body() body: unknown) {
    const item = ItemBody.parse(body);
    return setItem(this.store, userId(user), item);
  }
}
