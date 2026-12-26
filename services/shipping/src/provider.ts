import type { Dimensions, ShippingOption } from "@shop/contracts";

export type Parcel = Dimensions & { id: string; priceCents: number; quantity: number };
export type Rates = (cep: string, parcels: Parcel[]) => Promise<ShippingOption[]>;
type Env = Record<string, string | undefined>;

/** Tabela fictícia por região (1º dígito do CEP). Só para desenvolvimento e testes. */
export const tableRates: Rates = async (cep, parcels) => {
  const region = Number(cep[0]);
  const units = parcels.reduce((n, p) => n + p.quantity, 0);
  const base = region <= 1 ? 1500 : region <= 3 ? 2000 : region <= 7 ? 2800 : 2500;
  return [{ id: "padrao", name: "Padrão", priceCents: base + 200 * (units - 1), days: region <= 1 ? 2 : region <= 3 ? 4 : 8 }];
};

/** Cotação real: Correios, Jadlog e outras transportadoras habilitadas na conta. */
export function melhorEnvio(cfg: { token: string; originCep: string; contact: string; baseUrl: string; services?: string }): Rates {
  return async (cep, parcels) => {
    const res = await fetch(`${cfg.baseUrl}/api/v2/me/shipment/calculate`, {
      method: "POST", signal: AbortSignal.timeout(7000),
      headers: {
        accept: "application/json", "content-type": "application/json",
        authorization: `Bearer ${cfg.token}`, "user-agent": `Loja (${cfg.contact})`,
      },
      body: JSON.stringify({
        from: { postal_code: cfg.originCep }, to: { postal_code: cep }, services: cfg.services,
        products: parcels.map((p) => ({
          id: p.id, width: p.widthCm, height: p.heightCm, length: p.lengthCm, weight: p.weightGrams / 1000,
          insurance_value: p.priceCents / 100, quantity: p.quantity,
        })),
      }),
    });
    if (!res.ok) throw new Error(`Melhor Envio ${res.status}: ${(await res.text()).slice(0, 300)}`);
    const list = (await res.json()) as any[];
    return list
      .filter((s) => !s.error) // serviço que não atende o trecho ou o tamanho
      .map((s) => ({
        id: String(s.id), name: `${s.company?.name ?? ""} ${s.name}`.trim(),
        priceCents: Math.round(Number(s.custom_price ?? s.price) * 100), // custom_*: taxas e descontos da sua conta
        days: Number(s.custom_delivery_time ?? s.delivery_time),
      }))
      .sort((a, b) => a.priceCents - b.priceCents);
  };
}

export function ratesFromEnv(env: Env = process.env): { name: string; rates: Rates } {
  const token = env.MELHORENVIO_TOKEN;
  if (!token) {
    if (env.NODE_ENV === "production") throw new Error("Falta MELHORENVIO_TOKEN: a tabela fictícia não serve para produção");
    return { name: "tabela fictícia", rates: tableRates };
  }
  const originCep = (env.SHIPPING_ORIGIN_CEP ?? "").replace(/\D/g, "");
  const contact = env.MELHORENVIO_CONTACT_EMAIL;
  if (originCep.length !== 8 || !contact) throw new Error("Preencha SHIPPING_ORIGIN_CEP e MELHORENVIO_CONTACT_EMAIL");
  const production = env.MELHORENVIO_ENV === "production";
  return {
    name: `Melhor Envio (${production ? "produção" : "sandbox"})`,
    rates: melhorEnvio({
      token, originCep, contact, services: env.MELHORENVIO_SERVICES || undefined,
      baseUrl: production ? "https://melhorenvio.com.br" : "https://sandbox.melhorenvio.com.br",
    }),
  };
}
