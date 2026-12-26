import { Module } from "@nestjs/common";
import { consume, env, kafkaBus, openDb, serve } from "@shop/platform";
import { consoleMailer, resendMailer } from "./infrastructure/mailer.ts";
import { notificationEventHandlers } from "./presentation/events.ts";

const apiKey = process.env.RESEND_API_KEY;
const mailer = apiKey ? resendMailer(apiKey, () => env("MAIL_FROM")) : consoleMailer;

@Module({})
class App {}

const db = await openDb(env("DATABASE_URL_NOTIFICATION", "postgres://shop:shop@localhost:5432/notification"), "");
await consume(await kafkaBus(env("KAFKA_BROKERS", "localhost:9092")), "notification", db, notificationEventHandlers(mailer));
await serve(App, Number(process.env.PORT ?? 4008), { internal: true });
