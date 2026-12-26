import fastify from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { registerRoutes, type Services } from "../services/gateway/src/presentation/routes.ts";

describe("feature flags no gateway", () => {
  const off = new Set<string>();
  const seen: [string, string | undefined][] = [];
  const app = fastify();
  // porta 1: se a flag deixar passar, o proxy responde 502
  const services = new Proxy({} as Services, { get: () => "http://127.0.0.1:1" });

  beforeAll(async () => {
    registerRoutes(app, {
      services, internalToken: "t", admins: new Set(),
      authenticate: async () => ({ id: "u1", email: "u1@exemplo.com" }),
      flags: async (flag, _fallback, userId) => { seen.push([flag, userId]); return !off.has(flag); },
    });
    await app.ready();
  });
  afterAll(() => app.close());

  it("ligada: a chamada segue para o serviço", async () => {
    expect((await app.inject({ method: "POST", url: "/v1/orders" })).statusCode).toBe(502);
    expect(seen).toContainEqual(["checkout", "u1"]);
  });

  it("desligada: responde sem chamar o serviço", async () => {
    off.add("checkout").add("search").add("recommendations");
    expect((await app.inject({ method: "POST", url: "/v1/orders" })).statusCode).toBe(503);
    expect((await app.inject("/v1/search?q=a")).statusCode).toBe(503);
    const related = await app.inject("/v1/products/1/recommendations");
    expect([related.statusCode, related.json()]).toEqual([200, []]);
  });

  it("o webhook de pagamento nunca é bloqueado por flag", async () => {
    expect((await app.inject({ method: "POST", url: "/v1/webhooks/stripe" })).statusCode).toBe(502);
  });
});
