import { fileURLToPath } from "node:url";
import { SpanKind, SpanStatusCode, trace } from "@opentelemetry/api";
import { activityInfo } from "@temporalio/activity";
import { Client, Connection } from "@temporalio/client";
import { defaultPayloadConverter } from "@temporalio/common";
import { NativeConnection, Worker, type ActivityInterceptorsFactory } from "@temporalio/worker";
import { env } from "./http.ts";
import { currentTraceparent, withTraceparent } from "./trace.ts";

const TRACE_HEADER = "traceparent";

/** Continua, em cada atividade, o trace de quem iniciou o workflow. */
const traceActivity: ActivityInterceptorsFactory = () => ({
  inbound: {
    execute(input, next) {
      const header = input.headers[TRACE_HEADER];
      const parent = header ? defaultPayloadConverter.fromPayload<string>(header) : null;
      const { activityType, attempt, workflowExecution } = activityInfo();
      return withTraceparent(parent, () => trace.getTracer("shop").startActiveSpan(`activity ${activityType}`, {
        kind: SpanKind.CONSUMER,
        attributes: { "temporal.workflow.id": workflowExecution?.workflowId ?? "", "temporal.activity.attempt": attempt },
      }, async (span) => {
        try {
          return await next(input);
        } catch (e) {
          span.recordException(e as Error);
          span.setStatus({ code: SpanStatusCode.ERROR });
          throw e;
        } finally {
          span.end();
        }
      }));
    },
  },
});

/** Com `TEMPORAL_API_KEY` (Temporal Cloud) a conexão usa TLS. */
function options() {
  const apiKey = process.env.TEMPORAL_API_KEY || undefined;
  return {
    connection: { address: env("TEMPORAL_ADDRESS", "localhost:7233"), ...(apiKey ? { apiKey, tls: true } : {}) },
    namespace: process.env.TEMPORAL_NAMESPACE || "default",
  };
}

export async function temporalClient() {
  const { connection, namespace } = options();
  return new Client({
    connection: await Connection.connect(connection), namespace,
    interceptors: {
      workflow: [{
        start(input, next) {
          const parent = currentTraceparent();
          if (!parent) return next(input);
          return next({ ...input, headers: { ...input.headers, [TRACE_HEADER]: defaultPayloadConverter.toPayload(parent) } });
        },
      }],
    },
  });
}

export async function runWorker(taskQueue: string, activities: object, workflowsPath?: string) {
  const { connection, namespace } = options();
  const worker = await Worker.create({
    connection: await NativeConnection.connect(connection), namespace, taskQueue, activities, workflowsPath,
    interceptors: {
      activity: [traceActivity],
      workflowModules: workflowsPath ? [fileURLToPath(new URL("./temporal-workflow-interceptors.ts", import.meta.url))] : [],
    },
  });
  worker.run().catch((e) => {
    console.error("worker do Temporal parou", e);
    process.exit(1);
  });
  return worker;
}
