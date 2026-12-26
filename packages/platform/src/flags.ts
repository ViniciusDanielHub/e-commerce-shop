/**
 * Feature flags com OpenFeature + flagd (as regras ficam em um JSON versionado no Git).
 * Sem FLAGD_HOST, ou com o flagd fora do ar no início, vale o valor padrão do código.
 * Modo in-process: a avaliação é local e as últimas regras recebidas continuam valendo se o flagd cair.
 */
import { FlagdProvider } from "@openfeature/flagd-provider";
import { trace } from "@opentelemetry/api";
import { OpenFeature } from "@openfeature/server-sdk";
import { meter } from "./trace.ts";

export function featureFlags() {
  const host = process.env.FLAGD_HOST;
  if (host)
    OpenFeature.setProvider(new FlagdProvider({ host, port: Number(process.env.FLAGD_SYNC_PORT ?? 8015), resolverType: "in-process" }));
  const client = OpenFeature.getClient();
  return async (flag: string, fallback: boolean, userId?: string) => {
    const value = await client.getBooleanValue(flag, fallback, userId ? { targetingKey: userId } : {});
    // no-op sem SDK; o id do usuário não vai para a telemetria
    meter().createCounter("shop.flags.evaluations", { description: "avaliações de feature flags" }).add(1, { flag, value: String(value) });
    trace.getActiveSpan()?.setAttribute(`feature_flag.${flag}`, value);
    return value;
  };
}
