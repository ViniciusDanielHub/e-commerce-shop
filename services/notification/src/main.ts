import { Module } from "@nestjs/common";
import { consume, env, kafkaBus, openDb, serve } from "@shop/platform";
import { handlers, type Send } from "./domain.ts";

const apiKey = process.env.RESEND_API_KEY;
const send: Send = async (to, subject, text, key) => {
  if (!apiKey) return console.log(`[e-mail] para ${to}: ${subject}`);
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST", signal: AbortSignal.timeout(10_000),
    headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json", "idempotency-key": key },
    body: JSON.stringify({ from: env("MAIL_FROM"), to, subject, text }),
  });
  if (!res.ok) throw new Error(`e-mail ${res.status}`);
};

@Module({})
class App {}

const db = await openDb(env("DATABASE_URL_NOTIFICATION", "postgres://shop:shop@localhost:5432/notification"), "");
await consume(await kafkaBus(env("KAFKA_BROKERS", "localhost:9092")), "notification", db, handlers(send));
await serve(App, Number(process.env.PORT ?? 4008), { internal: true });
