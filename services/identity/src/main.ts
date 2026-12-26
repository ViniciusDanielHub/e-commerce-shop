import { Module } from "@nestjs/common";
import { betterAuth } from "better-auth";
import { getMigrations } from "better-auth/db/migration";
import { toNodeHandler } from "better-auth/node";
import { bearer, jwt } from "better-auth/plugins";
import pg from "pg";
import { env, serve } from "@shop/platform";

const port = Number(process.env.PORT ?? 4001);
const options = {
  baseURL: env("IDENTITY_URL", `http://localhost:${port}`),
  secret: env("BETTER_AUTH_SECRET", "dev-only-secret-troque-em-producao-0000"),
  database: new pg.Pool({ connectionString: env("DATABASE_URL_IDENTITY", "postgres://shop:shop@localhost:5432/identity") }),
  emailAndPassword: { enabled: true, minPasswordLength: 10 },
  trustedOrigins: [env("WEB_URL", "http://localhost:3000")],
  advanced: { ipAddress: { ipAddressHeaders: ["x-client-ip"] } },
  plugins: [bearer(), jwt()],
};
await (await getMigrations(options)).runMigrations();
const handler = toNodeHandler(betterAuth(options));

@Module({})
class App {}

await serve(App, port, {
  internal: true,
  setup: async (f) => f.register(async (scope) => {
    scope.removeAllContentTypeParsers();
    scope.addContentTypeParser("*", (_req, _payload, done) => done(null));
    scope.all("/api/auth/*", async (req, reply) => {
      reply.hijack();
      await handler(req.raw, reply.raw);
    });
  }),
});
