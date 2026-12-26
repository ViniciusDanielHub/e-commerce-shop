import "reflect-metadata";
import grpc from "@grpc/grpc-js";
import loader from "@grpc/proto-loader";
import { randomUUID } from "node:crypto";
import { Body, Controller, Delete, Get, HttpException, Inject, Module, NotFoundException, Param, Post, Put, Query } from "@nestjs/common";
import { z } from "zod";
import { and, ilike, eq, isNull } from "drizzle-orm";
import { CATALOG_PROTO } from "@shop/contracts";
import { emit, env, kafkaBus, openDb, serve, startRelay, type Db } from "@shop/platform";
import { createHash } from "node:crypto";
import { SCHEMA } from "./schema.ts";
import { activeVariants, products, remove, save, variants } from "./domain.ts";
import { detectStorage, sniff } from "./storage.ts";

const MAX_IMAGE = 5 * 1024 * 1024;
const storage = detectStorage();
console.log(`imagens: ${storage?.name ?? "nenhum armazenamento configurado"}`);

@Controller("products")
class Products {
  constructor(@Inject("DB") private db: Db) {}

  @Get()
  async list(@Query("q") q = "") {
    const rows = await this.db.select().from(products)
      .innerJoin(variants, eq(variants.productId, products.id))
      .where(and(isNull(products.deletedAt), isNull(variants.deletedAt), ilike(products.name, `%${q.replace(/[\\%_]/g, "\\$&")}%`))).orderBy(products.name, variants.name).limit(200);
    const map = new Map<string, typeof rows[number]["products"] & { variants: unknown[] }>();
    for (const r of rows) {
      if (!map.has(r.products.id)) map.set(r.products.id, { ...r.products, variants: [] });
      map.get(r.products.id)!.variants.push(r.variants);
    }
    return [...map.values()];
  }

  @Get(":slug")
  async one(@Param("slug") slug: string) {
    const [p] = await this.db.select().from(products).where(and(eq(products.slug, slug), isNull(products.deletedAt)));
    if (!p) throw new NotFoundException("produto não encontrado");
    return { ...p, variants: await this.db.select().from(variants).where(and(eq(variants.productId, p.id), isNull(variants.deletedAt))) };
  }
}

/** Uso interno (serviço de frete). O gateway não expõe esta rota. */
@Controller("internal/variants")
class InternalVariants {
  constructor(@Inject("DB") private db: Db) {}
  @Get() list(@Query("ids") ids = "") { return activeVariants(this.db, z.array(z.uuid()).min(1).max(50).parse(ids.split(","))); }
}

@Controller("admin/products")
class AdminProducts {
  constructor(@Inject("DB") private db: Db) {}
  @Post() create(@Body() body: unknown) { return save(this.db, randomUUID(), body, true); }
  @Delete(":id") delete(@Param("id") id: string) { return remove(this.db, z.uuid().parse(id)); }
  @Put(":id") update(@Param("id") id: string, @Body() body: unknown) { return save(this.db, z.uuid().parse(id), body, false); }

  @Put(":id/image")
  async image(@Param("id") param: string, @Body() body: unknown) {
    const id = z.uuid().parse(param);
    if (!storage) throw new HttpException("configure Cloudinary, R2 ou S3 no .env", 503);
    if (!Buffer.isBuffer(body)) throw new HttpException("envie o arquivo da imagem", 415);
    const kind = sniff(body);
    if (!kind) throw new HttpException("use JPEG, PNG ou WebP", 415);
    const [p] = await this.db.select({ id: products.id }).from(products).where(and(eq(products.id, id), isNull(products.deletedAt)));
    if (!p) throw new NotFoundException("produto não encontrado");
    const hash = createHash("sha256").update(body).digest("hex").slice(0, 16);
    const imageUrl = await storage.upload(`products/${id}/${hash}.${kind.ext}`, body, kind.type);
    await this.db.transaction(async (tx) => {
      await tx.update(products).set({ imageUrl }).where(eq(products.id, id));
      await emit(tx, "product.updated", { productId: id });
    });
    return { imageUrl };
  }
}

const db = await openDb(env("DATABASE_URL_CATALOG", "postgres://shop:shop@localhost:5432/catalog"), SCHEMA);

@Module({ controllers: [Products, AdminProducts, InternalVariants], providers: [{ provide: "DB", useValue: db }] })
class App {}

// gRPC: fonte de verdade do preço para o serviço de pedidos
const proto = grpc.loadPackageDefinition(loader.loadSync(CATALOG_PROTO, { keepCase: true })) as any;
const server = new grpc.Server();
server.addService(proto.catalog.Catalog.service, {
  GetVariants: async (call: any, done: any) => {
    try {
      const rows = await activeVariants(db, call.request.ids ?? []);
      done(null, { variants: rows.map((v) => ({ id: v.id, name: v.name, price_cents: v.priceCents })) });
    } catch (e) {
      console.error(e);
      done({ code: grpc.status.INTERNAL });
    }
  },
});
server.bindAsync(env("CATALOG_GRPC_BIND", "0.0.0.0:50051"), grpc.ServerCredentials.createInsecure(), (e) => { if (e) throw e; });

startRelay(db, await kafkaBus(env("KAFKA_BROKERS", "localhost:9092")));
await serve(App, Number(process.env.PORT ?? 4002), {
  internal: true,
  setup: async (f) => f.addContentTypeParser(/^image\//, { parseAs: "buffer", bodyLimit: MAX_IMAGE }, (_r, body, done) => done(null, body)),
});
