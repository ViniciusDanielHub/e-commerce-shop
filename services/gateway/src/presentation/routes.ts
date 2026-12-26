import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { authorize, type Access, type Authenticate } from "../application/authorize.ts";
import { features, type FlagName, type Flags } from "../application/flags.ts";
import { clientIp } from "./client-ip.ts";

export type Services = Record<"identity" | "catalog" | "cart" | "order" | "payment" | "shipping" | "search" | "inventory" | "recommendation" | "analytics", string>;
export type GatewayDeps = { services: Services; authenticate: Authenticate; admins: Set<string>; internalToken: string; flags: Flags; clientIpHeader?: string; limits?: { auth: number; quote: number } };
/** Rota que pode ser desligada por flag; `off` é a resposta enquanto estiver desligada. */
type Gate = { flag: FlagName; status: number; body: unknown };

export function registerRoutes(s: FastifyInstance, deps: GatewayDeps) {
  const { identity, catalog, cart, order, payment, shipping, search, inventory, recommendation, analytics } = deps.services;
  const limits = deps.limits ?? { auth: 10, quote: 30 };
  const proxy = (base: string, auth: Access, gate?: Gate) => async (req: FastifyRequest, reply: FastifyReply) => {
      // só repassa cabeçalhos conhecidos: o cliente não consegue forjar x-user-id
      const headers: Record<string, string> = { "x-internal-token": deps.internalToken, "x-client-ip": clientIp(req, deps.clientIpHeader) };
      for (const h of ["content-type", "authorization", "idempotency-key", "stripe-signature", "x-signature", "x-request-id", "origin"]) {
        const v = req.headers[h];
        if (typeof v === "string") headers[h] = v;
      }
      const access = await authorize(deps.authenticate, deps.admins, auth, req.headers.authorization);
      if (!access.ok) return reply.status(access.status).send({ message: access.message });
      if (gate && !(await deps.flags(gate.flag, true, access.user?.id))) return reply.status(gate.status).send(gate.body);
      if (access.user) {
        headers["x-user-id"] = access.user.id;
        headers["x-user-email"] = access.user.email;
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

  // token é opcional: serve para regras por usuário; visitante recebe o padrão
  s.get("/v1/features", async (req, reply) => {
    const user = req.headers.authorization ? await deps.authenticate(req.headers.authorization) : null;
    reply.header("cache-control", "no-store");
    return features(deps.flags, user?.id);
  });
  s.post("/api/auth/sign-in/email", { config: { rateLimit: { max: limits.auth, timeWindow: "1 minute" } } }, proxy(identity, false));
  s.post("/api/auth/sign-up/email", { config: { rateLimit: { max: limits.auth, timeWindow: "1 minute" } } }, proxy(identity, false));
  s.get("/v1/products", proxy(catalog, false));
  s.get("/v1/products/:slug", proxy(catalog, false));
  s.get("/v1/products/:id/recommendations", proxy(recommendation, false, { flag: "recommendations", status: 200, body: [] }));
  s.get("/v1/admin/analytics", proxy(analytics, "admin"));
  s.get("/v1/cart", proxy(cart, true));
  s.put("/v1/cart/items", proxy(cart, true));
  s.post("/v1/orders", proxy(order, true, { flag: "checkout", status: 503, body: { message: "compras temporariamente desativadas, tente mais tarde" } }));
  s.get("/v1/orders/:id", proxy(order, true));
  s.post("/v1/shipping/quote", { config: { rateLimit: { max: limits.quote, timeWindow: "1 minute" } } }, proxy(shipping, false));
  s.get("/v1/search", proxy(search, false, { flag: "search", status: 503, body: { message: "busca desativada" } }));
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
}
