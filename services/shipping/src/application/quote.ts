import type { Item, ShippingOption } from "@shop/contracts";
import { AppError } from "@shop/contracts/errors";
import type { Rates, Variants } from "./ports.ts";

export function createQuote(variants: Variants, rates: Rates) {
  const cache = new Map<string, { at: number; options: ShippingOption[] }>();
  return async (cep: string, items: Item[]) => {
    const key = JSON.stringify([cep, items.map((i) => [i.variantId, i.quantity]).sort()]);
    // o checkout recebe o mesmo valor que o cliente acabou de ver
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < 10 * 60_000) return { options: hit.options };
    const found = new Map((await variants(items.map((i) => i.variantId))).map((v) => [v.id, v]));
    const parcels = items.map((i) => {
      const v = found.get(i.variantId);
      if (!v) throw new AppError("produto indisponível", "invalid");
      return { ...v, quantity: i.quantity };
    });
    const options = await rates(cep, parcels).catch((e) => {
      console.error("frete", e.message);
      throw new AppError("não foi possível calcular o frete agora", "unavailable");
    });
    if (!options.length) throw new AppError("nenhuma transportadora atende este pedido", "invalid");
    if (cache.size >= 1000) cache.clear();
    cache.set(key, { at: Date.now(), options });
    return { options };
  };
}
