import grpc from "@grpc/grpc-js";
import loader from "@grpc/proto-loader";
import { CATALOG_PROTO } from "@shop/contracts";
import type { CatalogRepository } from "../application/ports.ts";

/** gRPC: fonte de verdade do preço para o serviço de pedidos. */
export function startGrpc(repo: CatalogRepository, bind: string) {
  const proto = grpc.loadPackageDefinition(loader.loadSync(CATALOG_PROTO, { keepCase: true })) as any;
  const server = new grpc.Server();
  server.addService(proto.catalog.Catalog.service, {
    GetVariants: async (call: any, done: any) => {
      try {
        const rows = await repo.activeVariants(call.request.ids ?? []);
        done(null, { variants: rows.map((v) => ({ id: v.id, name: v.name, price_cents: v.priceCents })) });
      } catch (e) {
        console.error(e);
        done({ code: grpc.status.INTERNAL });
      }
    },
  });
  server.bindAsync(bind, grpc.ServerCredentials.createInsecure(), (e) => { if (e) throw e; });
}
