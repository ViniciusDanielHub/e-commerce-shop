import { fileURLToPath } from "node:url";
import { Module, type Type } from "@nestjs/common";
import { MatchersV3, PactV3, Verifier } from "@pact-foundation/pact";
import { serve } from "@shop/platform";

// Tudo aqui é local, mas o verificador do Pact passa pelo proxy do ambiente se houver um. E sem telemetria.
for (const name of ["HTTP_PROXY", "HTTPS_PROXY", "http_proxy", "https_proxy"]) delete process.env[name];
process.env.PACT_DO_NOT_TRACK = "true";

export const TOKEN = "dev-internal-token";
export const { eachLike, integer, like, uuid, string } = MatchersV3;

const dir = fileURLToPath(new URL("../../pacts", import.meta.url));
export const pactFile = (consumer: string, provider: string) => `${dir}/${consumer}-${provider}.json`;
export const pact = (consumer: string, provider: string) => new PactV3({ consumer, provider, dir, logLevel: "warn" });

/** Sobe os controllers reais do provedor, com as dependências trocadas, e confere os contratos. */
export async function verify(provider: string, consumers: string[], controllers: Type[], deps: object,
  stateHandlers: Record<string, () => Promise<void>>) {
  @Module({ controllers, providers: [{ provide: "DEPS", useValue: deps }] })
  class App {}
  const app = await serve(App, 0, { internal: true });
  try {
    const { port } = app.getHttpServer().address() as { port: number };
    await new Verifier({
      provider, providerBaseUrl: `http://127.0.0.1:${port}`, pactUrls: consumers.map((c) => pactFile(c, provider)),
      stateHandlers, logLevel: "warn",
    }).verifyProvider();
  } finally {
    await app.close();
  }
}
