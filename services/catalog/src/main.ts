import "reflect-metadata";
import grpc from "@grpc/grpc-js";
import loader from "@grpc/proto-loader";
import { randomUUID } from "node:crypto";
import { Body, Controller, Get, HttpException, Inject, Module, NotFoundException, Param, Post, Put, Query } from "@nestjs/common";
import { z } from "zod";
import { ilike, eq, inArray } from "drizzle-orm";
import { pgTable, text, uuid, integer } from "drizzle-orm/pg-core";
import { CATALOG_PROTO, ProductBody } from "@shop/contracts";
import { emit, env, kafkaBus, openDb, serve, startRelay, type Db } from "@shop/platform";
import { createHash } from "node:crypto";
import { SCHEMA } from "./schema.ts";
import { detectStorage, sniff } from "./storage.ts";

const MAX_IMAGE = 5 * 1024 * 1024;
const storage = detectStorage();
console.log(`imagens: ${storage?.name ?? "nenhum armazenamento configurado"}`);

const products = pgTable("products", {
  id: uuid("id").primaryKey(), slug: text("slug").notNull(), name: text("name").notNull(),
  description: text("description").notNull(), imageUrl: text("image_url"),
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

/** Variantes não são apagadas: pedidos antigos apontam para elas. */
async function save(db: Db, id: string, body: unknown) {
  const p = ProductBody.parse(body);
  try {
    await db.transaction(async (tx) => {
      const data = { slug: p.slug, name: p.name, description: p.description };
      await tx.insert(products).values({ id, ...data }).onConflictDoUpdate({ target: products.id, set: data });
      for (const v of p.variants) {
        const row = { name: v.name, priceCents: v.priceCents };
        const r = await tx.insert(variants).values({ id: v.id ?? randomUUID(), productId: id, ...row })
          .onConflictDoUpdate({ target: variants.id, set: row, setWhere: eq(variants.productId, id) }).returning();
        if (!r.length) throw new HttpException("variante de outro produto", 409);
      }
      await emit(tx, "product.updated", { productId: id });
    });
  } catch (e: any) {
    if ((e.cause?.code ?? e.code) === "23505") throw new HttpException("slug já usado", 409);
    throw e;
  }
  return { id };
}

@Controller("admin/products")
class AdminProducts {
  constructor(@Inject("DB") private db: Db) {}
  @Post() create(@Body() body: unknown) { return save(this.db, randomUUID(), body); }
  @Put(":id") update(@Param("id") id: string, @Body() body: unknown) { return save(this.db, z.uuid().parse(id), body); }

  @Put(":id/image")
  async image(@Param("id") param: string, @Body() body: unknown) {
    const id = z.uuid().parse(param);
    if (!storage) throw new HttpException("configure Cloudinary, R2 ou S3 no .env", 503);
    if (!Buffer.isBuffer(body)) throw new HttpException("envie o arquivo da imagem", 415);
    const kind = sniff(body);
    if (!kind) throw new HttpException("use JPEG, PNG ou WebP", 415);
    const [p] = await this.db.select({ id: products.id }).from(products).where(eq(products.id, id));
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

@Module({ controllers: [Products, AdminProducts], providers: [{ provide: "DB", useValue: db }] })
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

startRelay(db, await kafkaBus(env("KAFKA_BROKERS", "localhost:9092")));
await serve(App, Number(process.env.PORT ?? 4002), {
  internal: true,
  setup: async (f) => f.addContentTypeParser(/^image\//, { parseAs: "buffer", bodyLimit: MAX_IMAGE }, (_r, body, done) => done(null, body)),
});
