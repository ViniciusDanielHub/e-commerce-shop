import "reflect-metadata";
import { timingSafeEqual } from "node:crypto";
import { Catch, HttpException, type ArgumentsHost, type ExceptionFilter, type Type } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { context, trace } from "@opentelemetry/api";
import { getRPCMetadata } from "@opentelemetry/core";
import { FastifyAdapter, type NestFastifyApplication } from "@nestjs/platform-fastify";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { AppError } from "@shop/contracts/errors";

export function env(name: string, fallback?: string): string {
  const v = process.env[name] ?? (process.env.NODE_ENV === "production" ? undefined : fallback);
  if (v === undefined) throw new Error(`Falta a variável de ambiente ${name}`);
  return v;
}

@Catch()
class Errors implements ExceptionFilter {
  catch(e: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse();
    if (e instanceof z.ZodError) return res.status(400).send({ message: "dados inválidos", issues: e.issues });
    if (e instanceof AppError) return res.status(e.statusCode).send({ message: e.message });
    if (e instanceof HttpException) return res.status(e.getStatus()).send({ message: e.message });
    const status = (e as { statusCode?: number }).statusCode ?? 500;
    if (status >= 500) console.error(e);
    res.status(status).send({ message: status >= 500 ? "erro interno" : (e as Error).message });
  }
}

const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** Sobe um serviço Nest+Fastify. `internal`: só aceita chamadas do gateway (token compartilhado). */
export async function serve(module: Type, port: number, opts: { internal?: boolean; open?: string[]; setup?: (f: FastifyInstance) => Promise<unknown> } = {}) {
  const app = await NestFactory.create<NestFastifyApplication>(module, new FastifyAdapter(), { rawBody: true, logger: ["error", "warn"] });
  app.useGlobalFilters(new Errors());
  // nome do span e métricas por rota (`/orders/:id`), não por URL
  app.getHttpAdapter().getInstance().addHook("onRequest", async (req) => {
    const route = req.routeOptions.url;
    if (!route) return;
    const metadata = getRPCMetadata(context.active());
    if (metadata) metadata.route = route;
    trace.getActiveSpan()?.updateName(`${req.method} ${route}`).setAttribute("http.route", route);
  });
  if (opts.internal) {
    const token = env("INTERNAL_TOKEN", "dev-internal-token");
    const open = ["/health", ...(opts.open ?? [])];
    app.getHttpAdapter().getInstance().addHook("onRequest", async (req, reply) => {
      if (!open.includes(req.url.split("?")[0]!) && !same(String(req.headers["x-internal-token"] ?? ""), token))
        return reply.status(401).send({ message: "não autorizado" });
    });
  }
  app.getHttpAdapter().getInstance().get("/health", async () => ({ ok: true }));
  await opts.setup?.(app.getHttpAdapter().getInstance() as unknown as FastifyInstance); // rotas antes do listen
  await app.listen(port, "0.0.0.0");
  console.log(`serviço na porta ${port}`);
  return app;
}
