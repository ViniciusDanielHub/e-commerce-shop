import "reflect-metadata";
import { BadRequestException, Controller, Get, Headers, HttpCode, Inject, Module, NotFoundException, Param, Post, Query, Req, type RawBodyRequest } from "@nestjs/common";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { consume, env, kafkaBus, openDb, serve, startRelay, type Db } from "@shop/platform";
import { runWorker } from "@shop/platform/temporal";
import { activities, applyWebhook, handlers, SCHEMA } from "./domain.ts";
import {
  fakeProvider, fakeRefund, mercadoPagoRefund, stripeRefund, mercadoPagoCancel, mercadoPagoGet, mercadoPagoProvider, stripeCancel, stripeProvider,
  verifyMercadoPago, verifySignature,
} from "./provider.ts";

const name = z.enum(["fake", "stripe", "mercadopago"]).parse(env("PAYMENT_PROVIDER", "fake"));
const setup = {
  fake: () => ({ publicKey: "", charge: fakeProvider, cancel: undefined, refund: fakeRefund }),
  stripe: () => {
    const key = env("STRIPE_SECRET_KEY");
    return { publicKey: env("STRIPE_PUBLISHABLE_KEY"), charge: stripeProvider(key), cancel: stripeCancel(key), refund: stripeRefund(key) };
  },
  mercadopago: () => {
    const key = env("MP_ACCESS_TOKEN");
    return { publicKey: env("MP_PUBLIC_KEY"), charge: mercadoPagoProvider(key, process.env.MP_NOTIFICATION_URL || undefined), cancel: mercadoPagoCancel(key), refund: mercadoPagoRefund(key) };
  },
}[name]();
const limits = {
  maxAmountCents: Number(env("FRAUD_MAX_AMOUNT_CENTS", "1000000")),
  maxAttemptsPerHour: Number(env("FRAUD_MAX_ATTEMPTS_HOUR", "10")),
  maxDeclinesPerDay: Number(env("FRAUD_MAX_DECLINES_DAY", "3")),
};

@Controller("payments")
class Payments {
  constructor(@Inject("DB") private db: Db) {}

  @Get("config")
  config() {
    return { provider: name, publicKey: setup.publicKey };
  }

  @Get(":orderId")
  async one(@Headers("x-user-id") user: string, @Param("orderId") id: string) {
    const { rows } = await this.db.execute(sql`SELECT status, client_secret AS "clientSecret" FROM payments
      WHERE order_id = ${z.uuid().parse(id)} AND user_id = ${user}`);
    if (!rows[0]) throw new NotFoundException("pagamento não encontrado");
    return rows[0];
  }
}

@Controller("webhooks")
class Webhooks {
  constructor(@Inject("DB") private db: Db) {}

  @Post("stripe") @HttpCode(200)
  async stripe(@Req() req: RawBodyRequest<unknown>, @Headers("stripe-signature") sig = "") {
    const raw = req.rawBody?.toString() ?? "";
    if (name !== "stripe" || !verifySignature(raw, sig, env("STRIPE_WEBHOOK_SECRET"))) throw new BadRequestException("assinatura inválida");
    const ev = JSON.parse(raw);
    const status = ev.type === "payment_intent.succeeded" ? "succeeded"
      : ev.type === "payment_intent.payment_failed" || ev.type === "payment_intent.canceled" ? "failed" : null;
    if (status) await applyWebhook(this.db, ev.id, ev.data.object.id, status);
    return { received: true };
  }

  @Post("mercadopago") @HttpCode(200)
  async mercadopago(@Query("data.id") id = "", @Query("type") type = "",
    @Headers("x-signature") sig = "", @Headers("x-request-id") requestId = "") {
    if (name !== "mercadopago" || !verifyMercadoPago(String(id), requestId, sig, env("MP_WEBHOOK_SECRET")))
      throw new BadRequestException("assinatura inválida");
    if (type === "payment") {
      // o aviso não é a verdade: o estado é consultado na API
      const status = await mercadoPagoGet(env("MP_ACCESS_TOKEN"), String(id));
      if (status !== "pending") await applyWebhook(this.db, `mp_${id}_${status}`, String(id), status);
    }
    return { received: true };
  }
}

const db = await openDb(env("DATABASE_URL_PAYMENT", "postgres://shop:shop@localhost:5432/payment"), SCHEMA);
const bus = await kafkaBus(env("KAFKA_BROKERS", "localhost:9092"));

@Module({ controllers: [Payments, Webhooks], providers: [{ provide: "DB", useValue: db }] })
class App {}

await runWorker("payment", activities(db, setup, limits));
await consume(bus, "payment", db, handlers, Infinity);
startRelay(db, bus);
await serve(App, Number(process.env.PORT ?? 4006), { internal: true, open: ["/webhooks/stripe", "/webhooks/mercadopago"] });
