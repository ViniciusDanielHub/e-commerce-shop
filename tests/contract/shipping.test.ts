/** Contrato order -> shipping (cotação de frete). */
import { rmSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { shippingQuote } from "../../services/order/src/infrastructure/shipping-http.ts";
import { createQuote } from "../../services/shipping/src/application/quote.ts";
import { tableRates } from "../../services/shipping/src/infrastructure/rates.ts";
import { ShippingController } from "../../services/shipping/src/presentation/http.ts";
import { eachLike, integer, like, pact, pactFile, string, TOKEN, verify } from "./support.ts";

const VARIANT = "00000000-0000-4000-8000-000000000001";
const UNKNOWN = "99999999-0000-4000-8000-000000000000";
const request = (variantId: string) => ({
  method: "POST" as const, path: "/shipping/quote",
  headers: { "content-type": "application/json", "x-internal-token": TOKEN },
  body: { cep: "01001000", items: [{ variantId, quantity: 1 }] },
});

beforeAll(() => rmSync(pactFile("order", "shipping"), { force: true }));

describe("consumidor order", () => {
  it("recebe as opções de frete", () =>
    pact("order", "shipping")
      .given("o produto está à venda").uponReceiving("cotação")
      .withRequest(request(VARIANT))
      .willRespondWith({ status: 200, body: { options: eachLike({ id: string("padrao"), name: like("Padrão"), priceCents: integer(1500), days: integer(2) }) } })
      .executeTest(async (server) => {
        const options = await shippingQuote(server.url, TOKEN)("01001000", [{ variantId: VARIANT, quantity: 1 }]);
        expect(options[0]!.priceCents).toBe(1500);
      }));

  it("produto indisponível vira erro com a mensagem do provedor", () =>
    pact("order", "shipping")
      .given("o produto saiu do catálogo").uponReceiving("cotação de produto removido")
      .withRequest(request(UNKNOWN))
      .willRespondWith({ status: 422, body: { message: like("produto indisponível") } })
      .executeTest(async (server) => {
        await expect(shippingQuote(server.url, TOKEN)("01001000", [{ variantId: UNKNOWN, quantity: 1 }]))
          .rejects.toMatchObject({ statusCode: 422, message: "produto indisponível" });
      }));
});

describe("provedor shipping", () => {
  it("cumpre o contrato", async () => {
    const quote = createQuote(
      async (ids) => (ids.includes(VARIANT) ? [{ id: VARIANT, priceCents: 5990, weightGrams: 300, widthCm: 15, heightCm: 5, lengthCm: 20 }] : []),
      tableRates,
    );
    await verify("shipping", ["order"], [ShippingController], { quote }, {
      "o produto está à venda": async () => {},
      "o produto saiu do catálogo": async () => {},
    });
  }, 30_000);
});
