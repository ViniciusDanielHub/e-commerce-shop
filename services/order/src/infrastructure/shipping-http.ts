import type { ShippingOption } from "@shop/contracts";
import { AppError, kindOfStatus } from "@shop/contracts/errors";
import type { Quote } from "../application/ports.ts";

export const shippingQuote = (baseUrl: string, internalToken: string): Quote => async (cep, items) => {
  const res = await fetch(`${baseUrl}/shipping/quote`, {
    method: "POST", body: JSON.stringify({ cep, items }), signal: AbortSignal.timeout(9000),
    headers: { "content-type": "application/json", "x-internal-token": internalToken },
  });
  if (!res.ok) throw new AppError(((await res.json()) as { message: string }).message, kindOfStatus(res.status));
  return ((await res.json()) as { options: ShippingOption[] }).options;
};
