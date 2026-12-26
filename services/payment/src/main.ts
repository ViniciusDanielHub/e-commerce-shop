import "reflect-metadata";
import { Module } from "@nestjs/common";
import { z } from "zod";
import { consume, env, kafkaBus, openDb, serve, startRelay } from "@shop/platform";
import { runWorker } from "@shop/platform/temporal";
import { paymentActivities } from "./application/activities.ts";
import {
  fakeProvider, fakeRefund, mercadoPagoRefund, stripeRefund, mercadoPagoCancel, mercadoPagoGet, mercadoPagoProvider, stripeCancel, stripeProvider,
  verifyMercadoPago, verifySignature,
} from "./infrastructure/providers.ts";
import { paymentIntake, paymentRepository, SCHEMA } from "./infrastructure/repository.ts";
import { paymentEventHandlers } from "./presentation/events.ts";
import { PaymentsController, WebhooksController, type PaymentHttpDeps } from "./presentation/http.ts";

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

const db = await openDb(env("DATABASE_URL_PAYMENT", "postgres://shop:shop@localhost:5432/payment"), SCHEMA);
const bus = await kafkaBus(env("KAFKA_BROKERS", "localhost:9092"));
const repo = paymentRepository(db);
const deps: PaymentHttpDeps = {
  repo, provider: name, publicKey: setup.publicKey,
  verifyStripe: (raw, sig) => verifySignature(raw, sig, env("STRIPE_WEBHOOK_SECRET")),
  verifyMercadoPago: (id, requestId, sig) => verifyMercadoPago(id, requestId, sig, env("MP_WEBHOOK_SECRET")),
  mercadoPagoStatus: (id) => mercadoPagoGet(env("MP_ACCESS_TOKEN"), id),
};

@Module({ controllers: [PaymentsController, WebhooksController], providers: [{ provide: "DEPS", useValue: deps }] })
class App {}

await runWorker("payment", paymentActivities(repo, setup, limits));
await consume(bus, "payment", db, paymentEventHandlers(paymentIntake), Infinity);
startRelay(db, bus);
await serve(App, Number(process.env.PORT ?? 4006), { internal: true, open: ["/webhooks/stripe", "/webhooks/mercadopago"] });
