import { Module } from "@nestjs/common";
import rateLimit from "@fastify/rate-limit";
import { env, serve } from "@shop/platform";
import { featureFlags } from "@shop/platform/flags";
import { identitySession } from "./infrastructure/identity-session.ts";
import { clientIp } from "./presentation/client-ip.ts";
import { registerRoutes } from "./presentation/routes.ts";

const url = (name: string, port: number) => env(`${name}_URL`, `http://localhost:${port}`);
const services = {
  identity: url("IDENTITY", 4001), catalog: url("CATALOG", 4002), cart: url("CART", 4003), order: url("ORDER", 4004),
  inventory: url("INVENTORY", 4005), payment: url("PAYMENT", 4006), shipping: url("SHIPPING", 4007), search: url("SEARCH", 4009),
  recommendation: url("RECOMMENDATION", 4010), analytics: url("ANALYTICS", 4011),
};
// ids (não e-mails: o e-mail ainda não é verificado) de quem pode usar o painel
const admins = new Set(env("ADMIN_USER_IDS", "").split(",").filter(Boolean));
const internalToken = env("INTERNAL_TOKEN", "dev-internal-token");
const authenticate = identitySession(services.identity, internalToken);

@Module({})
class App {}

const flags = featureFlags();
// vazio em desenvolvimento; em produção atrás do Cloudflare: cf-connecting-ip
const clientIpHeader = process.env.CLIENT_IP_HEADER || undefined;

await serve(App, Number(process.env.PORT ?? 4000), {
  setup: async (f) => f.register(async (s) => {
    await s.register(rateLimit, { max: 120, timeWindow: "1 minute", keyGenerator: (req) => clientIp(req, clientIpHeader) });
    s.removeAllContentTypeParsers();
    s.addContentTypeParser("*", { parseAs: "buffer" }, (_r, body, done) => done(null, body));
    registerRoutes(s, { services, authenticate, admins, internalToken, flags, clientIpHeader });
  }),
});
