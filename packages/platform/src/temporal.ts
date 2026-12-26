import { Client, Connection } from "@temporalio/client";
import { NativeConnection, Worker } from "@temporalio/worker";
import { env } from "./http.ts";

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
  return new Client({ connection: await Connection.connect(connection), namespace });
}

export async function runWorker(taskQueue: string, activities: object, workflowsPath?: string) {
  const { connection, namespace } = options();
  const worker = await Worker.create({
    connection: await NativeConnection.connect(connection), namespace, taskQueue, activities, workflowsPath,
  });
  worker.run().catch((e) => {
    console.error("worker do Temporal parou", e);
    process.exit(1);
  });
  return worker;
}
