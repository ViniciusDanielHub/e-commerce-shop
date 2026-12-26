import { BadRequestException, Controller, Get, Headers, HttpCode, Inject, Param, Post, Query, Req, type RawBodyRequest } from "@nestjs/common";
import { z } from "zod";
import { AppError } from "@shop/contracts/errors";
import type { PaymentRepository, Status } from "../application/ports.ts";
import { applyWebhook } from "../application/webhooks.ts";

/** O que a camada HTTP precisa; as implementações são montadas no main. */
export type PaymentHttpDeps = {
  repo: PaymentRepository;
  provider: string;
  publicKey: string;
  verifyStripe(raw: string, signature: string): boolean;
  verifyMercadoPago(id: string, requestId: string, signature: string): boolean;
  mercadoPagoStatus(id: string): Promise<Status>;
};

@Controller("payments")
export class PaymentsController {
  constructor(@Inject("DEPS") private deps: PaymentHttpDeps) {}

  @Get("config")
  config() { return { provider: this.deps.provider, publicKey: this.deps.publicKey }; }

  @Get(":orderId")
  async one(@Headers("x-user-id") user: string, @Param("orderId") id: string) {
    const found = await this.deps.repo.findForUser(z.uuid().parse(id), user);
    if (!found) throw new AppError("pagamento não encontrado", "not_found");
    return found;
  }
}

@Controller("webhooks")
export class WebhooksController {
  constructor(@Inject("DEPS") private deps: PaymentHttpDeps) {}

  @Post("stripe") @HttpCode(200)
  async stripe(@Req() req: RawBodyRequest<unknown>, @Headers("stripe-signature") sig = "") {
    const raw = req.rawBody?.toString() ?? "";
    if (this.deps.provider !== "stripe" || !this.deps.verifyStripe(raw, sig)) throw new BadRequestException("assinatura inválida");
    const ev = JSON.parse(raw);
    const status = ev.type === "payment_intent.succeeded" ? "succeeded"
      : ev.type === "payment_intent.payment_failed" || ev.type === "payment_intent.canceled" ? "failed" : null;
    if (status) await applyWebhook(this.deps.repo, ev.id, ev.data.object.id, status);
    return { received: true };
  }

  @Post("mercadopago") @HttpCode(200)
  async mercadopago(@Query("data.id") id = "", @Query("type") type = "",
    @Headers("x-signature") sig = "", @Headers("x-request-id") requestId = "") {
    if (this.deps.provider !== "mercadopago" || !this.deps.verifyMercadoPago(String(id), requestId, sig))
      throw new BadRequestException("assinatura inválida");
    if (type === "payment") {
      // o aviso não é a verdade: o estado é consultado na API
      const status = await this.deps.mercadoPagoStatus(String(id));
      if (status !== "pending") await applyWebhook(this.deps.repo, `mp_${id}_${status}`, String(id), status);
    }
    return { received: true };
  }
}
