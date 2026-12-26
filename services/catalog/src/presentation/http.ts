import { randomUUID } from "node:crypto";
import { Body, Controller, Delete, Get, Inject, Param, Post, Put, Query } from "@nestjs/common";
import { z } from "zod";
import { ProductBody } from "@shop/contracts";
import type { CatalogRepository, Storage } from "../application/ports.ts";
import { getProduct, getProductById, removeProduct, saveProduct, uploadImage } from "../application/products.ts";

export type CatalogDeps = { repo: CatalogRepository; storage: Storage | null };

@Controller("products")
export class ProductsController {
  constructor(@Inject("DEPS") private deps: CatalogDeps) {}
  @Get() list(@Query("q") q = "") { return this.deps.repo.search(q); }
  @Get(":slug") one(@Param("slug") slug: string) { return getProduct(this.deps.repo, slug); }
}

/** Uso interno (serviço de frete). O gateway não expõe esta rota. */
@Controller("internal/variants")
export class InternalVariantsController {
  constructor(@Inject("DEPS") private deps: CatalogDeps) {}
  @Get() list(@Query("ids") ids = "") { return this.deps.repo.activeVariants(z.array(z.uuid()).min(1).max(50).parse(ids.split(","))); }
}

@Controller("internal/products")
export class InternalProductsController {
  constructor(@Inject("DEPS") private deps: CatalogDeps) {}
  @Get(":id") one(@Param("id") id: string) { return getProductById(this.deps.repo, z.uuid().parse(id)); }
}

@Controller("admin/products")
export class AdminProductsController {
  constructor(@Inject("DEPS") private deps: CatalogDeps) {}
  @Post() create(@Body() body: unknown) { return saveProduct(this.deps.repo, randomUUID(), ProductBody.parse(body), true); }
  @Put(":id") update(@Param("id") id: string, @Body() body: unknown) { return saveProduct(this.deps.repo, z.uuid().parse(id), ProductBody.parse(body), false); }
  @Delete(":id") delete(@Param("id") id: string) { return removeProduct(this.deps.repo, z.uuid().parse(id)); }
  @Put(":id/image") image(@Param("id") id: string, @Body() body: unknown) { return uploadImage(this.deps.repo, this.deps.storage, z.uuid().parse(id), body); }
}
