/**
 * OpenTelemetry. Carregado com `--import` ANTES do serviço, para instrumentar as bibliotecas.
 * Sem OTEL_EXPORTER_OTLP_ENDPOINT nada é ligado (testes e desenvolvimento simples não mudam).
 * Os padrões OTEL_* (amostragem, atributos, protocolo) valem normalmente.
 */
import { register } from "node:module";
import { hostname } from "node:os";
import { basename } from "node:path";
import { format } from "node:util";

if (process.env.OTEL_EXPORTER_OTLP_ENDPOINT) {
  process.env.OTEL_SERVICE_NAME ||= process.env.SERVICE || basename(process.cwd());
  process.env.OTEL_TRACES_EXPORTER ||= "otlp";
  process.env.OTEL_METRICS_EXPORTER ||= "otlp";
  process.env.OTEL_LOGS_EXPORTER ||= "otlp";
  process.env.OTEL_METRIC_EXPORT_INTERVAL ||= "15000";
  // sem isto, réplicas do mesmo serviço sobrescrevem as métricas umas das outras
  process.env.OTEL_RESOURCE_ATTRIBUTES = [`service.instance.id=${hostname()}-${process.pid}`, process.env.OTEL_RESOURCE_ATTRIBUTES].filter(Boolean).join(",");

  // necessário para instrumentar bibliotecas importadas via ESM
  register("@opentelemetry/instrumentation/hook.mjs", import.meta.url);

  const { NodeSDK } = await import("@opentelemetry/sdk-node");
  const { HttpInstrumentation } = await import("@opentelemetry/instrumentation-http");
  const { UndiciInstrumentation } = await import("@opentelemetry/instrumentation-undici");
  const { PgInstrumentation } = await import("@opentelemetry/instrumentation-pg");
  const { IORedisInstrumentation } = await import("@opentelemetry/instrumentation-ioredis");
  const { KafkaJsInstrumentation } = await import("@opentelemetry/instrumentation-kafkajs");
  const { GrpcInstrumentation } = await import("@opentelemetry/instrumentation-grpc");
  // a API de logs que o NodeSDK registra é a do @opentelemetry/api (o pacote api-logs tem outro registro)
  const { logs, SeverityNumber } = await import("@opentelemetry/api");

  const sdk = new NodeSDK({
    instrumentations: [
      new HttpInstrumentation({ ignoreIncomingRequestHook: (req) => req.url === "/health" }),
      // requireParent: o polling do outbox e de métricas não vira um trace por consulta
      new UndiciInstrumentation({ requireParentforSpans: true }),
      new PgInstrumentation({ requireParentSpan: true }),
      new IORedisInstrumentation({ requireParentSpan: true }),
      new KafkaJsInstrumentation(),
      new GrpcInstrumentation(),
    ],
  });
  sdk.start();

  // console.* continua no stdout e também vai para o Loki, com trace_id do contexto atual
  const logger = logs.getLogger("console");
  for (const [method, severityNumber, severityText] of [
    ["log", SeverityNumber.INFO, "INFO"], ["info", SeverityNumber.INFO, "INFO"],
    ["warn", SeverityNumber.WARN, "WARN"], ["error", SeverityNumber.ERROR, "ERROR"],
  ] as const) {
    const original = console[method].bind(console);
    console[method] = (...args: unknown[]) => {
      original(...args);
      logger.emit({ severityNumber, severityText, body: format(...args) });
    };
  }

  process.once("SIGTERM", () => {
    void sdk.shutdown().catch(() => {}).finally(() => {
      // se ninguém mais trata o sinal (ex.: worker do Temporal), encerra como antes
      if (process.listenerCount("SIGTERM") === 0) process.kill(process.pid, "SIGTERM");
    });
  });
}
