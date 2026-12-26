import "reflect-metadata";
import { BadRequestException, Controller, Headers, HttpCode, Inject, Module, Post, Req, type RawBodyRequest } from "@nestjs/common";
import { consume, env, kafkaBus, openDb, serve, startRelay, type Db } from "@shop/platform";
import { applyWebhook, handlers, SCHEMA } from "./domain.ts";
import { fakeProvider, stripeCancel, stripeProvider, verifySignature } from "./provider.ts";

const secret = env("STRIPE_WEBHOOK_SECRET", "whsec_dev");
const useFake = env("PAYMENT_PROVIDER", "fake") === "fake";

@Controller("webhooks")
class Webhooks {
  constructor(@Inject("DB") private db: Db) {}

  @Post("stripe") @HttpCode(200)
  async stripe(@Req() req: RawBodyRequest<unknown>, @Headers("stripe-signature") sig = "") {
    const raw = req.rawBody?.toString() ?? "";
    if (!verifySignature(raw, sig, secret)) throw new BadRequestException("assinatura inválida");
    const ev = JSON.parse(raw);
    const status = ev.type === "payment_intent.succeeded" ? "succeeded"
      : ev.type === "payment_intent.payment_failed" || ev.type === "payment_intent.canceled" ? "failed" : null;
    if (status) await applyWebhook(this.db, ev.id, ev.data.object.id, status);
    return { received: true };
  }
}

const db = await openDb(env("DATABASE_URL_PAYMENT", "postgres://shop:shop@localhost:5432/payment"), SCHEMA);
const bus = await kafkaBus(env("KAFKA_BROKERS", "localhost:9092"));

@Module({ controllers: [Webhooks], providers: [{ provide: "DB", useValue: db }] })
class App {}

await consume(bus, "payment", db, useFake ? handlers(fakeProvider)
  : handlers(stripeProvider(env("STRIPE_SECRET_KEY")), stripeCancel(env("STRIPE_SECRET_KEY"))), Infinity);
startRelay(db, bus);
await serve(App, Number(process.env.PORT ?? 4006), { internal: true, open: ["/webhooks/stripe"] });
