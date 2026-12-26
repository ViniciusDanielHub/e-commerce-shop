import { randomUUID } from "node:crypto";
import { HttpException } from "@nestjs/common";
import { and, eq, inArray, isNull, notInArray, sql } from "drizzle-orm";
import { integer, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { ProductBody } from "@shop/contracts";
import { emit, type Db } from "@shop/platform";

export const products = pgTable("products", {
  id: uuid("id").primaryKey(), slug: text("slug").notNull(), name: text("name").notNull(),
  description: text("description").notNull(), imageUrl: text("image_url"),
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
});
export const variants = pgTable("variants", {
  id: uuid("id").primaryKey(), productId: uuid("product_id").notNull(), name: text("name").notNull(),
  priceCents: integer("price_cents").notNull(),
  weightGrams: integer("weight_grams").notNull().default(300), widthCm: integer("width_cm").notNull().default(15),
  heightCm: integer("height_cm").notNull().default(5), lengthCm: integer("length_cm").notNull().default(20),
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
});

export const activeVariants = (db: Db, ids: string[]) =>
  db.select().from(variants).where(and(inArray(variants.id, ids), isNull(variants.deletedAt)));

/**
 * Cria ou edita. Variação fora da lista deixa de ser vendida, mas não é apagada:
 * pedidos antigos apontam para ela.
 */
export async function save(db: Db, id: string, body: unknown, create: boolean) {
  const p = ProductBody.parse(body);
  try {
    await db.transaction(async (tx) => {
      const data = { slug: p.slug, name: p.name, description: p.description };
      if (create) await tx.insert(products).values({ id, ...data });
      else {
        const found = await tx.update(products).set(data).where(and(eq(products.id, id), isNull(products.deletedAt))).returning();
        if (!found.length) throw new HttpException("produto não encontrado", 404);
      }
      const kept: string[] = [];
      for (const { id: variantId = randomUUID(), ...row } of p.variants) {
        const r = await tx.insert(variants).values({ id: variantId, productId: id, ...row })
          .onConflictDoUpdate({ target: variants.id, set: { ...row, deletedAt: null }, setWhere: eq(variants.productId, id) }).returning();
        if (!r.length) throw new HttpException("variante de outro produto", 409);
        kept.push(variantId);
      }
      await tx.update(variants).set({ deletedAt: new Date() })
        .where(and(eq(variants.productId, id), notInArray(variants.id, kept), isNull(variants.deletedAt)));
      await emit(tx, "product.updated", { productId: id });
    });
  } catch (e: any) {
    if ((e.cause?.code ?? e.code) === "23505") throw new HttpException("slug já usado", 409);
    throw e;
  }
  return { id };
}

/** Exclusão lógica. O slug é liberado para um produto novo. */
export async function remove(db: Db, id: string) {
  await db.transaction(async (tx) => {
    const now = new Date();
    const found = await tx.update(products).set({ deletedAt: now, slug: sql`${products.slug} || '--' || ${id}` })
      .where(and(eq(products.id, id), isNull(products.deletedAt))).returning();
    if (!found.length) return; // já removido
    await tx.update(variants).set({ deletedAt: now }).where(and(eq(variants.productId, id), isNull(variants.deletedAt)));
    await emit(tx, "product.deleted", { productId: id });
  });
  return { ok: true };
}
