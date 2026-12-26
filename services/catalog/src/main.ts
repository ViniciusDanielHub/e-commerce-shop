import "reflect-metadata";
import grpc from "@grpc/grpc-js";
import loader from "@grpc/proto-loader";
import { Controller, Get, Inject, Module, NotFoundException, Param, Query } from "@nestjs/common";
import { ilike, eq, inArray } from "drizzle-orm";
import { pgTable, text, uuid, integer } from "drizzle-orm/pg-core";
import { CATALOG_PROTO } from "@shop/contracts";
import { env, openDb, serve, type Db } from "@shop/platform";
import { SCHEMA } from "./schema.ts";

const products = pgTable("products", {
  id: uuid("id").primaryKey(), slug: text("slug").notNull(), name: text("name").notNull(),
  description: text("description").notNull(),
});
const variants = pgTable("variants", {
  id: uuid("id").primaryKey(), productId: uuid("product_id").notNull(), name: text("name").notNull(),
  priceCents: integer("price_cents").notNull(),
});

@Controller("products")
class Products {
  constructor(@Inject("DB") private db: Db) {}

  @Get()
  async list(@Query("q") q = "") {
    const rows = await this.db.select().from(products)
      .innerJoin(variants, eq(variants.productId, products.id))
      .where(ilike(products.name, `%${q.replace(/[\\%_]/g, "\\$&")}%`)).orderBy(products.name, variants.name).limit(200);
    const map = new Map<string, typeof rows[number]["products"] & { variants: unknown[] }>();
    for (const r of rows) {
      if (!map.has(r.products.id)) map.set(r.products.id, { ...r.products, variants: [] });
      map.get(r.products.id)!.variants.push(r.variants);
    }
    return [...map.values()];
  }

  @Get(":slug")
  async one(@Param("slug") slug: string) {
    const [p] = await this.db.select().from(products).where(eq(products.slug, slug));
    if (!p) throw new NotFoundException("produto não encontrado");
    return { ...p, variants: await this.db.select().from(variants).where(eq(variants.productId, p.id)) };
  }
}

const db = await openDb(env("DATABASE_URL_CATALOG", "postgres://shop:shop@localhost:5432/catalog"), SCHEMA);

@Module({ controllers: [Products], providers: [{ provide: "DB", useValue: db }] })
class App {}

// gRPC: fonte de verdade do preço para o serviço de pedidos
const proto = grpc.loadPackageDefinition(loader.loadSync(CATALOG_PROTO, { keepCase: true })) as any;
const server = new grpc.Server();
server.addService(proto.catalog.Catalog.service, {
  GetVariants: async (call: any, done: any) => {
    try {
      const rows = await db.select().from(variants).where(inArray(variants.id, call.request.ids ?? []));
      done(null, { variants: rows.map((v) => ({ id: v.id, name: v.name, price_cents: v.priceCents })) });
    } catch (e) {
      console.error(e);
      done({ code: grpc.status.INTERNAL });
    }
  },
});
server.bindAsync(env("CATALOG_GRPC_BIND", "0.0.0.0:50051"), grpc.ServerCredentials.createInsecure(), (e) => { if (e) throw e; });

await serve(App, Number(process.env.PORT ?? 4002), { internal: true });
