import "reflect-metadata";
import { Module } from "@nestjs/common";
import { TOPIC } from "@shop/contracts";
import { env, kafkaBus, serve } from "@shop/platform";
import { clickHouse } from "./infrastructure/clickhouse.ts";
import { onAnalyticsEvent } from "./presentation/events.ts";
import { AnalyticsController } from "./presentation/http.ts";

const store = clickHouse({
  url: env("CLICKHOUSE_URL", "http://localhost:8123"), user: env("CLICKHOUSE_USER", "shop"),
  password: env("CLICKHOUSE_PASSWORD", "shop"), database: env("CLICKHOUSE_DATABASE", "shop"),
});

@Module({ controllers: [AnalyticsController], providers: [{ provide: "STORE", useValue: store }] })
class App {}

const bus = await kafkaBus(env("KAFKA_BROKERS", "localhost:9092"));
// só consome depois de criar as tabelas; enquanto isso os eventos esperam no Kafka
const start = async (): Promise<void> => {
  try {
    await store.migrate();
    await bus.subscribe(`analytics.${TOPIC}`, onAnalyticsEvent(store));
  } catch (e: any) {
    console.error("analytics", e.message);
    setTimeout(start, 5000);
  }
};
start();
await serve(App, Number(process.env.PORT ?? 4011), { internal: true });
