import { sql } from "drizzle-orm";
import type { Db, Tx } from "@shop/platform";
import type { ProductIndex, PurchaseLog, Recommender } from "../application/ports.ts";
import { DIMENSIONS } from "../domain/embedding.ts";
import type { Recommendation } from "../domain/product.ts";

export const SCHEMA = `
CREATE EXTENSION IF NOT EXISTS vector;
CREATE TABLE IF NOT EXISTS items (product_id uuid PRIMARY KEY, slug text NOT NULL, name text NOT NULL, image_url text,
  price_cents int NOT NULL, embedding vector(${DIMENSIONS}) NOT NULL);
CREATE INDEX IF NOT EXISTS items_embedding ON items USING hnsw (embedding vector_cosine_ops);
CREATE TABLE IF NOT EXISTS item_variants (variant_id uuid PRIMARY KEY, product_id uuid NOT NULL);
CREATE TABLE IF NOT EXISTS purchases (order_id uuid NOT NULL, variant_id uuid NOT NULL, paid boolean NOT NULL DEFAULT false,
  PRIMARY KEY (order_id, variant_id));
CREATE INDEX IF NOT EXISTS purchases_variant ON purchases (variant_id) WHERE paid;
`;

export const productIndex = (db: Db | Tx): ProductIndex => ({
  async save(p, embedding) {
    const price = Math.min(...p.variants.map((v) => v.priceCents));
    await db.execute(sql`INSERT INTO items VALUES (${p.id}, ${p.slug}, ${p.name}, ${p.imageUrl}, ${price}, ${JSON.stringify(embedding)}::vector)
      ON CONFLICT (product_id) DO UPDATE SET slug = excluded.slug, name = excluded.name, image_url = excluded.image_url,
        price_cents = excluded.price_cents, embedding = excluded.embedding`);
    // variações antigas ficam: o histórico de compras aponta para elas
    for (const v of p.variants)
      await db.execute(sql`INSERT INTO item_variants VALUES (${v.id}, ${p.id}) ON CONFLICT DO NOTHING`);
  },
  async remove(id) {
    await db.execute(sql`DELETE FROM items WHERE product_id = ${id}`);
  },
});

export const purchaseLog = (tx: Tx): PurchaseLog => ({
  async created(orderId, variantIds) {
    for (const v of variantIds) await tx.execute(sql`INSERT INTO purchases VALUES (${orderId}, ${v}) ON CONFLICT DO NOTHING`);
  },
  async setPaid(orderId, paid) {
    await tx.execute(sql`UPDATE purchases SET paid = ${paid} WHERE order_id = ${orderId}`);
  },
});

/** Junta os mais parecidos (pgvector) com os comprados no mesmo pedido; a compra conjunta pesa mais. */
export const recommender = (db: Db): Recommender => ({
  async related(productId, limit) {
    const { rows } = await db.execute(sql`
      WITH source AS (SELECT embedding FROM items WHERE product_id = ${productId}),
      bought AS (
        SELECT v2.product_id, count(DISTINCT p1.order_id) AS n FROM item_variants v1
        JOIN purchases p1 ON p1.variant_id = v1.variant_id AND p1.paid
        JOIN purchases p2 ON p2.order_id = p1.order_id
        JOIN item_variants v2 ON v2.variant_id = p2.variant_id
        WHERE v1.product_id = ${productId} AND v2.product_id <> ${productId} GROUP BY v2.product_id),
      candidates AS (
        (SELECT product_id FROM items WHERE product_id <> ${productId}
          ORDER BY embedding <=> (SELECT embedding FROM source) LIMIT 50)
        UNION SELECT product_id FROM bought)
      SELECT i.product_id AS id, i.slug, i.name, i.image_url AS "imageUrl", i.price_cents AS "priceCents"
      FROM candidates c JOIN items i USING (product_id) CROSS JOIN source s LEFT JOIN bought b USING (product_id)
      ORDER BY 1 - (i.embedding <=> s.embedding) + ln(1 + coalesce(b.n, 0)) DESC, i.product_id LIMIT ${limit}`);
    return rows as Recommendation[];
  },
});
