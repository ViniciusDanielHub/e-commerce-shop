import { Module } from "@nestjs/common";
import rateLimit from "@fastify/rate-limit";
import type { FastifyReply, FastifyRequest } from "fastify";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { env, serve } from "@shop/platform";

const url = (name: string, port: number) => env(`${name}_URL`, `http://localhost:${port}`);
const identity = url("IDENTITY", 4001), catalog = url("CATALOG", 4002), cart = url("CART", 4003),
  order = url("ORDER", 4004), payment = url("PAYMENT", 4006),
  shipping = url("SHIPPING", 4007), search = url("SEARCH", 4009), inventory = url("INVENTORY", 4005);
// ids (não e-mails: o e-mail ainda não é verificado) de quem pode usar o painel
const admins = new Set(env("ADMIN_USER_IDS", "").split(",").filter(Boolean));
const internal = env("INTERNAL_TOKEN", "dev-internal-token");
const jwks = createRemoteJWKSet(new URL(`${identity}/api/auth/jwks`), { headers: { "x-internal-token": internal } });

async function user(req: FastifyRequest): Promise<{ id: string; email: string } | null> {
  const session = req.headers.authorization;
  if (!session) return null;
  // troca o token de sessão por um JWT curto e valida a assinatura
  const res = await fetch(`${identity}/api/auth/token`, { headers: { authorization: session, "x-internal-token": internal } });
  if (!res.ok) return null;
  const { token } = (await res.json()) as { token: string };
  const { sub, email } = (await jwtVerify(token, jwks)).payload;
  return sub ? { id: sub, email: String(email) } : null;
}

function proxy(base: string, auth: boolean | "admin") {
  return async (req: FastifyRequest, reply: FastifyReply) => {
    // só repassa cabeçalhos conhecidos: o cliente não consegue forjar x-user-id
    const headers: Record<string, string> = { "x-internal-token": internal, "x-client-ip": req.ip };
    for (const h of ["content-type", "authorization", "idempotency-key", "stripe-signature", "x-signature", "x-request-id", "origin"]) {
      const v = req.headers[h];
      if (typeof v === "string") headers[h] = v;
    }
    if (auth) {
      const u = await user(req);
      if (!u) return reply.status(401).send({ message: "faça login" });
      if (auth === "admin" && !admins.has(u.id))
        return reply.status(403).send({ message: `sem permissão. Para liberar, inclua ${u.id} em ADMIN_USER_IDS` });
      headers["x-user-id"] = u.id;
      headers["x-user-email"] = u.email;
    }
    let res: Response;
    try {
      res = await fetch(base + (req.method === "GET" && req.url === "/v1/admin/products" ? "/products" : req.url.replace(/^\/v1/, "")), {
      method: req.method, headers, redirect: "manual", signal: AbortSignal.timeout(req.url.endsWith("/image") ? 30_000 : 10_000),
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
  s.post("/v1/shipping/quote", { config: { rateLimit: { max: 30, timeWindow: "1 minute" } } }, proxy(shipping, false));
  s.get("/v1/search", proxy(search, false));
  s.get("/v1/admin/products", proxy(catalog, "admin"));
  s.post("/v1/admin/products", proxy(catalog, "admin"));
  s.put("/v1/admin/products/:id", proxy(catalog, "admin"));
  s.delete("/v1/admin/products/:id", proxy(catalog, "admin"));
  s.put("/v1/admin/products/:id/image", { bodyLimit: 5 * 1024 * 1024 }, proxy(catalog, "admin"));
  s.post("/v1/admin/orders/:id/refund", proxy(order, "admin"));
  s.get("/v1/admin/stock", proxy(inventory, "admin"));
  s.put("/v1/admin/stock/:id", proxy(inventory, "admin"));
  s.get("/v1/admin/orders", proxy(order, "admin"));
  s.get("/v1/admin/shipments", proxy(shipping, "admin"));
  s.post("/v1/admin/shipments/:id/ship", proxy(shipping, "admin"));
  s.post("/v1/webhooks/stripe", proxy(payment, false));
  s.post("/v1/webhooks/mercadopago", proxy(payment, false));
  s.get("/v1/payments/config", proxy(payment, false));
  s.get("/v1/payments/:orderId", proxy(payment, true));
  }),
});
