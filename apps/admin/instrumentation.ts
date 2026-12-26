import { registerOTel } from "@vercel/otel";

/** Liga o tracing do Next quando há um coletor configurado. */
export function register() {
  if (!process.env.OTEL_EXPORTER_OTLP_ENDPOINT) return;
  registerOTel({
    serviceName: process.env.OTEL_SERVICE_NAME || "admin",
    // só o gateway recebe o contexto do trace
    instrumentationConfig: { fetch: { propagateContextUrls: [process.env.GATEWAY_URL ?? "http://localhost:4000"] } },
  });
}
