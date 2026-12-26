import type { AnalyticsStore } from "../application/ports.ts";
import type { Report } from "../domain/report.ts";

export type ClickHouseConfig = { url: string; user: string; password: string; database: string };

export function clickHouse({ url, user, password, database }: ClickHouseConfig) {
  if (!/^\w+$/.test(database)) throw new Error("nome de banco inválido");
  async function run(query: string, params: Record<string, string> = {}, body?: string) {
    const search = new URLSearchParams({ query, output_format_json_quote_64bit_integers: "0", ...params });
    const res = await fetch(`${url}/?${search}`, {
      method: "POST", body: body ?? "", signal: AbortSignal.timeout(10_000),
      headers: { "x-clickhouse-user": user, "x-clickhouse-key": password },
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`ClickHouse ${res.status}: ${text.slice(0, 300)}`);
    return text;
  }
  const rows = async <T>(query: string, days: number) =>
    (JSON.parse(await run(`${query} FORMAT JSON`, { param_days: String(days) })) as { data: T[] }).data;
  const insert = async (table: string, data: object[]) => {
    await run(`INSERT INTO ${database}.${table} FORMAT JSONEachRow`, {}, data.map((r) => JSON.stringify(r)).join("\n"));
  };

  /** Um pedido por linha, só os criados no período. `FINAL` descarta eventos repetidos. */
  const orders = `(SELECT order_id, sumIf(total_cents, type = 'created') AS total, minIf(at, type = 'created') AS created_at,
      countIf(type = 'paid') > 0 AS is_paid, countIf(type = 'cancelled') > 0 AS is_cancelled, countIf(type = 'refunded') > 0 AS is_refunded
    FROM ${database}.order_events FINAL GROUP BY order_id
    HAVING countIf(type = 'created') > 0 AND created_at >= now() - toIntervalDay({days:UInt16}))`;

  const store: AnalyticsStore = {
    record: (orderId, type, totalCents = 0) => insert("order_events", [{ order_id: orderId, type, total_cents: totalCents }]),
    recordLines: (orderId, lines) => insert("order_items", lines.map((l) => ({ order_id: orderId, variant_id: l.variantId, quantity: l.quantity }))),
    async report(days) {
      const [summary, daily, topVariants] = await Promise.all([
        rows<Report["summary"]>(`SELECT count() AS orders, countIf(is_paid) AS paid, countIf(is_cancelled) AS cancelled,
          countIf(is_refunded) AS refunded, sumIf(total, is_paid AND NOT is_refunded) AS revenueCents FROM ${orders}`, days),
        rows<Report["daily"][number]>(`SELECT toString(toDate(created_at, 'America/Sao_Paulo')) AS day, count() AS paid, sum(total) AS revenueCents
          FROM ${orders} WHERE is_paid AND NOT is_refunded GROUP BY day ORDER BY day`, days),
        rows<Report["topVariants"][number]>(`SELECT toString(variant_id) AS variantId, sum(quantity) AS quantity FROM ${database}.order_items FINAL
          WHERE order_id IN (SELECT order_id FROM ${orders} WHERE is_paid AND NOT is_refunded)
          GROUP BY variant_id ORDER BY quantity DESC, variantId LIMIT 10`, days),
      ]);
      return { summary: summary[0]!, daily, topVariants };
    },
  };

  async function migrate() {
    await run(`CREATE DATABASE IF NOT EXISTS ${database}`);
    await run(`CREATE TABLE IF NOT EXISTS ${database}.order_events (order_id UUID, type LowCardinality(String), total_cents UInt64,
      at DateTime DEFAULT now()) ENGINE = ReplacingMergeTree ORDER BY (order_id, type)`);
    await run(`CREATE TABLE IF NOT EXISTS ${database}.order_items (order_id UUID, variant_id UUID, quantity UInt32)
      ENGINE = ReplacingMergeTree ORDER BY (order_id, variant_id)`);
  }

  return { ...store, migrate };
}
