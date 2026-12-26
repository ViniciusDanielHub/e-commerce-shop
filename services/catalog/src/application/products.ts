import { createHash, randomUUID } from "node:crypto";
import { AppError } from "@shop/contracts/errors";
import { sniff } from "../domain/image.ts";
import type { ProductData, VariantInput } from "../domain/product.ts";
import type { CatalogRepository, Storage } from "./ports.ts";

const notFound = () => new AppError("produto não encontrado", "not_found");

/**
 * Cria ou edita. Variação fora da lista deixa de ser vendida, mas não é apagada:
 * pedidos antigos apontam para ela.
 */
export async function saveProduct(repo: CatalogRepository, id: string, p: ProductData & { variants: VariantInput[] }, create: boolean) {
  await repo.transaction(async (tx) => {
    const data = { slug: p.slug, name: p.name, description: p.description };
    if (create) await tx.insertProduct(id, data);
    else if (!(await tx.updateProduct(id, data))) throw notFound();
    const kept: string[] = [];
    for (const { id: variantId = randomUUID(), ...row } of p.variants) {
      if (!(await tx.upsertVariant(id, variantId, row))) throw new AppError("variante de outro produto", "conflict");
      kept.push(variantId);
    }
    await tx.removeVariantsExcept(id, kept);
    await tx.emit("product.updated", { productId: id });
  });
  return { id };
}

export async function removeProduct(repo: CatalogRepository, id: string) {
  await repo.transaction(async (tx) => {
    if (await tx.removeProduct(id)) await tx.emit("product.deleted", { productId: id });
  });
  return { ok: true };
}

export async function getProduct(repo: CatalogRepository, slug: string) {
  const p = await repo.findBySlug(slug);
  if (!p) throw notFound();
  return p;
}

export async function getProductById(repo: CatalogRepository, id: string) {
  const p = await repo.findById(id);
  if (!p) throw notFound();
  return p;
}

export async function uploadImage(repo: CatalogRepository, storage: Storage | null, id: string, body: unknown) {
  if (!storage) throw new AppError("configure Cloudinary, R2 ou S3 no .env", "unavailable");
  if (!Buffer.isBuffer(body)) throw new AppError("envie o arquivo da imagem", "unsupported");
  const kind = sniff(body);
  if (!kind) throw new AppError("use JPEG, PNG ou WebP", "unsupported");
  if (!(await repo.exists(id))) throw notFound();
  const hash = createHash("sha256").update(body).digest("hex").slice(0, 16);
  const imageUrl = await storage.upload(`products/${id}/${hash}.${kind.ext}`, body, kind.type);
  await repo.transaction(async (tx) => {
    await tx.setImage(id, imageUrl);
    await tx.emit("product.updated", { productId: id });
  });
  return { imageUrl };
}
