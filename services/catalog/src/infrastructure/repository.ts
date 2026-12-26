import { and, eq, ilike, inArray, isNull, notInArray, sql, type SQL } from "drizzle-orm";
import { integer, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { AppError } from "@shop/contracts/errors";
import { emit, type Db, type Tx } from "@shop/platform";
import type { CatalogRepository, CatalogTx, ProductWithVariants } from "../application/ports.ts";

const products = pgTable("products", {
  id: uuid("id").primaryKey(), slug: text("slug").notNull(), name: text("name").notNull(),
  description: text("description").notNull(), imageUrl: text("image_url"),
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
});
const variants = pgTable("variants", {
  id: uuid("id").primaryKey(), productId: uuid("product_id").notNull(), name: text("name").notNull(),
  priceCents: integer("price_cents").notNull(),
  weightGrams: integer("weight_grams").notNull().default(300), widthCm: integer("width_cm").notNull().default(15),
  heightCm: integer("height_cm").notNull().default(5), lengthCm: integer("length_cm").notNull().default(20),
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
});

const alive = (id: string) => and(eq(products.id, id), isNull(products.deletedAt));

const writer = (tx: Tx): CatalogTx => ({
  async insertProduct(id, data) {
    await tx.insert(products).values({ id, ...data });
  },
  async updateProduct(id, data) {
    return (await tx.update(products).set(data).where(alive(id)).returning()).length > 0;
  },
  async upsertVariant(productId, variantId, row) {
    const r = await tx.insert(variants).values({ id: variantId, productId, ...row })
      .onConflictDoUpdate({ target: variants.id, set: { ...row, deletedAt: null }, setWhere: eq(variants.productId, productId) }).returning();
    return r.length > 0;
  },
  async removeVariantsExcept(productId, kept) {
    await tx.update(variants).set({ deletedAt: new Date() })
      .where(and(eq(variants.productId, productId), notInArray(variants.id, kept), isNull(variants.deletedAt)));
  },
  async removeProduct(id) {
    const now = new Date();
    const found = await tx.update(products).set({ deletedAt: now, slug: sql`${products.slug} || '--' || ${id}` }).where(alive(id)).returning();
    if (!found.length) return false;
    await tx.update(variants).set({ deletedAt: now }).where(and(eq(variants.productId, id), isNull(variants.deletedAt)));
    return true;
  },
  async setImage(id, imageUrl) {
    await tx.update(products).set({ imageUrl }).where(eq(products.id, id));
  },
  emit: (type, data) => emit(tx, type, data),
});

async function findOne(db: Db, match: SQL) {
  const [p] = await db.select().from(products).where(and(match, isNull(products.deletedAt)));
  return p && { ...p, variants: await db.select().from(variants).where(and(eq(variants.productId, p.id), isNull(variants.deletedAt))) };
}

export const catalogRepository = (db: Db): CatalogRepository => ({
  async transaction(work) {
    try {
      return await db.transaction((tx) => work(writer(tx)));
    } catch (e: any) {
      if ((e.cause?.code ?? e.code) === "23505") throw new AppError("slug já usado", "conflict");
      throw e;
    }
  },
  async search(q) {
    const rows = await db.select().from(products)
      .innerJoin(variants, eq(variants.productId, products.id))
      .where(and(isNull(products.deletedAt), isNull(variants.deletedAt), ilike(products.name, `%${q.replace(/[\\%_]/g, "\\$&")}%`))).orderBy(products.name, variants.name).limit(200);
    const map = new Map<string, ProductWithVariants>();
    for (const r of rows) {
      if (!map.has(r.products.id)) map.set(r.products.id, { ...r.products, variants: [] });
      map.get(r.products.id)!.variants.push(r.variants);
    }
    return [...map.values()];
  },
  findBySlug: (slug) => findOne(db, eq(products.slug, slug)),
  findById: (id) => findOne(db, eq(products.id, id)),
  exists: async (id) => (await db.select({ id: products.id }).from(products).where(alive(id))).length > 0,
  activeVariants: (ids) => db.select().from(variants).where(and(inArray(variants.id, ids), isNull(variants.deletedAt))),
});
