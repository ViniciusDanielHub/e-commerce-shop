import type { ParcelData, Variants } from "../application/ports.ts";

export const catalogVariants = (baseUrl: string, internalToken: string): Variants => async (ids) => {
  const res = await fetch(`${baseUrl}/internal/variants?ids=${ids.join(",")}`, {
    headers: { "x-internal-token": internalToken }, signal: AbortSignal.timeout(2000),
  });
  if (!res.ok) throw new Error(`catálogo ${res.status}`);
  return (await res.json()) as ParcelData[];
};
