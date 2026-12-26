import { Module } from "@nestjs/common";
import rateLimit from "@fastify/rate-limit";
import type { FastifyReply, FastifyRequest } from "fastify";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { env, serve } from "@shop/platform";

const url = (name: string, port: number) => env(`${name}_URL`, `http://localhost:${port}`);
const identity = url("IDENTITY", 4001), catalog = url("CATALOG", 4002), cart = url("CART", 4003),
  order = url("ORDER", 4004), payment = url("PAYMENT", 4006);
const internal = env("INTERNAL_TOKEN", "dev-internal-token");
const jwks = createRemoteJWKSet(new URL(`${identity}/api/auth/jwks`), { headers: { "x-internal-token": internal } });

async function userId(req: FastifyRequest): Promise<string | null> {
  const session = req.headers.authorization;
  if (!session) return null;
  // troca o token de sessão por um JWT curto e valida a assinatura
  const res = await fetch(`${identity}/api/auth/token`, { headers: { authorization: session, "x-internal-token": internal } });
  if (!res.ok) return null;
  const { token } = (await res.json()) as { token: string };
  return (await jwtVerify(token, jwks)).payload.sub ?? null;
}

function proxy(base: string, auth: boolean) {
  return async (req: FastifyRequest, reply: FastifyReply) => {
    // só repassa cabeçalhos conhecidos: o cliente não consegue forjar x-user-id
    const headers: Record<string, string> = { "x-internal-token": internal, "x-client-ip": req.ip };
    for (const h of ["content-type", "authorization", "idempotency-key", "stripe-signature", "origin"]) {
      const v = req.headers[h];
      if (typeof v === "string") headers[h] = v;
    }
    if (auth) {
      const id = await userId(req);
      if (!id) return reply.status(401).send({ message: "faça login" });
      headers["x-user-id"] = id;
    }
    let res: Response;
    try {
      res = await fetch(base + req.url.replace(/^\/v1/, ""), {
      method: req.method, headers, redirect: "manual", signal: AbortSignal.timeout(10_000),
      body: req.method === "GET" || req.method === "HEAD" ? undefined : new Uint8Array((req.body as Buffer | undefined) ?? []),
      });
    } catch {
      return reply.status(502).send({ message: "serviço indisponível" });
    }
    for (const h of ["content-type", "set-auth-token"]) if (res.headers.get(h)) reply.header(h, res.headers.get(h)!);
    return reply.status(res.status).send(Buffer.from(await res.arrayBuffer()));
  };
}

@Module({})
class App {}

await serve(App, Number(process.env.PORT ?? 4000), {
  setup: async (f) => f.register(async (s) => {
  await s.register(rateLimit, { max: 120, timeWindow: "1 minute" });
  s.removeAllContentTypeParsers();
  s.addContentTypeParser("*", { parseAs: "buffer" }, (_r, body, done) => done(null, body));
  s.post("/api/auth/sign-in/email", { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } }, proxy(identity, false));
  s.post("/api/auth/sign-up/email", { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } }, proxy(identity, false));
  s.get("/v1/products", proxy(catalog, false));
  s.get("/v1/products/:slug", proxy(catalog, false));
  s.get("/v1/cart", proxy(cart, true));
  s.put("/v1/cart/items", proxy(cart, true));
  s.post("/v1/orders", proxy(order, true));
  s.get("/v1/orders/:id", proxy(order, true));
  s.post("/v1/webhooks/stripe", proxy(payment, false));
  }),
});
