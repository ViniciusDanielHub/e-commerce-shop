import { Module } from "@nestjs/common";
import { env, serve } from "@shop/platform";
import { createAuthHandler } from "./infrastructure/auth.ts";

const port = Number(process.env.PORT ?? 4001);
const handler = await createAuthHandler({
  baseURL: env("IDENTITY_URL", `http://localhost:${port}`),
  secret: env("BETTER_AUTH_SECRET", "dev-only-secret-troque-em-producao-0000"),
  databaseUrl: env("DATABASE_URL_IDENTITY", "postgres://shop:shop@localhost:5432/identity"),
  webUrl: env("WEB_URL", "http://localhost:3000"),
});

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
