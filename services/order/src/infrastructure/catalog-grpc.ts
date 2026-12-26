import grpc from "@grpc/grpc-js";
import loader from "@grpc/proto-loader";
import { CATALOG_PROTO } from "@shop/contracts";
import type { Prices } from "../application/ports.ts";

export function catalogPrices(address: string): Prices {
  const proto = grpc.loadPackageDefinition(loader.loadSync(CATALOG_PROTO, { keepCase: true })) as any;
  const catalog = new proto.catalog.Catalog(address, grpc.credentials.createInsecure());
  return (ids) =>
    new Promise((ok, fail) => catalog.GetVariants({ ids }, { deadline: Date.now() + 3000 }, (e: Error | null, r: any) =>
      e ? fail(e) : ok(new Map((r.variants ?? []).map((v: any) => [v.id, v.price_cents])))));
}
