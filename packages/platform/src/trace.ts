/** Utilitários de contexto e métricas. Sem SDK ligado, tudo aqui é no-op. */
import { context, metrics, propagation, ROOT_CONTEXT } from "@opentelemetry/api";

/** Contexto atual em formato W3C, para guardar junto de um dado (ex.: outbox). */
export function currentTraceparent(): string | null {
  const carrier: Record<string, string> = {};
  propagation.inject(context.active(), carrier);
  return carrier.traceparent ?? null;
}

/** Executa `fn` como continuação do trace guardado. */
export function withTraceparent<T>(traceparent: string | null | undefined, fn: () => T): T {
  if (!traceparent) return fn();
  return context.with(propagation.extract(ROOT_CONTEXT, { traceparent }), fn);
}

// preguiçoso: o meter só é pedido depois que o SDK subiu
export const meter = () => metrics.getMeter("shop");
