import { readFileSync } from "node:fs";
import fastify from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { FLAGS } from "../services/gateway/src/application/flags.ts";
import { clientIp } from "../services/gateway/src/presentation/client-ip.ts";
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

  it("/v1/features informa o estado para o frontend, com o usuário quando há token", async () => {
    off.clear();
    off.add("checkout");
    seen.length = 0;
    const res = await app.inject({ url: "/v1/features", headers: { authorization: "Bearer x" } });
    expect(res.json()).toEqual({ checkout: false, search: true, recommendations: true });
    expect(seen).toContainEqual(["checkout", "u1"]);
    seen.length = 0;
    await app.inject("/v1/features");
    expect(seen).toContainEqual(["checkout", undefined]);
  });

  it("o webhook de pagamento nunca é bloqueado por flag", async () => {
    expect((await app.inject({ method: "POST", url: "/v1/webhooks/stripe" })).statusCode).toBe(502);
  });
});

describe("configuração", () => {
  it("toda flag usada no código existe no flags.json", () => {
    const file = JSON.parse(readFileSync(new URL("../infra/k8s/base/flags.json", import.meta.url), "utf8"));
    expect(Object.keys(file.flags).sort()).toEqual([...FLAGS].sort());
  });

  it("IP do cliente: só confia no cabeçalho quando configurado e válido", () => {
    const req = (value?: string) => ({ ip: "10.0.0.1", headers: value ? { "cf-connecting-ip": value } : {} }) as never;
    expect(clientIp(req("203.0.113.7"))).toBe("10.0.0.1");
    expect(clientIp(req("203.0.113.7"), "CF-Connecting-IP")).toBe("203.0.113.7");
    expect(clientIp(req("lixo"), "cf-connecting-ip")).toBe("10.0.0.1");
    expect(clientIp(req(), "cf-connecting-ip")).toBe("10.0.0.1");
  });
});
