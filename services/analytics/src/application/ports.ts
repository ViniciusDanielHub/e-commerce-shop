import type { OrderEventType, OrderLine, Report } from "../domain/report.ts";

/** Gravar o mesmo evento de novo não pode contar duas vezes. */
export interface AnalyticsStore {
  record(orderId: string, type: OrderEventType, totalCents?: number): Promise<void>;
  recordLines(orderId: string, lines: OrderLine[]): Promise<void>;
  report(days: number): Promise<Report>;
}
