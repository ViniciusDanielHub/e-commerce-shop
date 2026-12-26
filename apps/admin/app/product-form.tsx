"use client";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@shop/ui/components/button";
import { Input } from "@shop/ui/components/input";
import { Label } from "@shop/ui/components/label";

export type Variant = { id: string; name: string; priceCents: number; weightGrams: number; widthCm: number; heightCm: number; lengthCm: number };
export type Product = { id: string; slug: string; name: string; description: string; imageUrl: string | null; variants: Variant[] };
export type ProductInput = { slug: string; name: string; description: string; variants: (Omit<Variant, "id"> & { id?: string })[] };

const PARCEL = [["weightGrams", "weight", 30000, 300], ["widthCm", "width", 100, 15], ["heightCm", "height", 100, 5], ["lengthCm", "length", 100, 20]] as const;

/** Criação e edição. O estado inicial é copiado uma vez: a atualização automática do painel não apaga o que está sendo digitado. */
export function ProductForm({ product, busy, onSave, onCancel }:
  { product?: Product; busy: boolean; onSave: (p: ProductInput) => Promise<unknown>; onCancel?: () => void }) {
  const t = useTranslations("admin");
  const blank = () => ({ key: crypto.randomUUID(), variant: undefined as Variant | undefined });
  const initial = () => product ? product.variants.map((v) => ({ key: v.id, variant: v as Variant | undefined })) : [{ key: "nova", variant: undefined }];
  const [rows, setRows] = useState(initial);

  return (
    <form className="space-y-3" onSubmit={async (e) => {
      e.preventDefault();
      const form = e.currentTarget;
      const data = new FormData(form);
      const text = (name: string) => String(data.get(name) ?? "");
      try {
        await onSave({
          slug: text("slug"), name: text("name"), description: text("description"),
          variants: rows.map(({ key, variant }) => ({
            id: variant?.id,
            name: text(`name-${key}`),
            priceCents: Math.round(Number(text(`price-${key}`)) * 100),
            ...Object.fromEntries(PARCEL.map(([field]) => [field, Number(text(`${field}-${key}`))])) as Pick<Variant, (typeof PARCEL)[number][0]>,
          })),
        });
        if (!product) { form.reset(); setRows([blank()]); }
      } catch { /* o erro aparece no topo do painel */ }
    }}>
      <div className="grid gap-2 sm:grid-cols-3">
        <Label className="flex-col items-start">{t("name")}<Input name="name" defaultValue={product?.name} required minLength={2} maxLength={120} /></Label>
        <Label className="flex-col items-start">{t("slug")}<Input name="slug" defaultValue={product?.slug} required pattern="[a-z0-9\-]{2,80}" /></Label>
        <Label className="flex-col items-start">{t("description")}<Input name="description" defaultValue={product?.description} maxLength={2000} /></Label>
      </div>
      <p className="text-muted-foreground text-sm">{t("parcelHint")}</p>
      {rows.map(({ key, variant }) => (
        <div key={key} className="grid grid-cols-2 items-end gap-2 sm:grid-cols-7">
          <Label className="flex-col items-start">{t("variantName")}<Input name={`name-${key}`} defaultValue={variant?.name} required maxLength={60} /></Label>
          <Label className="flex-col items-start">{t("price")}<Input name={`price-${key}`} type="number" step="0.01" min="0.01" defaultValue={variant && variant.priceCents / 100} required /></Label>
          {PARCEL.map(([field, label, max, fallback]) => (
            <Label key={field} className="flex-col items-start">{t(label)}<Input name={`${field}-${key}`} type="number" min={1} max={max} defaultValue={variant?.[field] ?? fallback} required /></Label>
          ))}
          <Button type="button" variant="ghost" size="sm" disabled={rows.length === 1} aria-label={t("removeVariant")}
            onClick={() => setRows(rows.filter((r) => r.key !== key))}>×</Button>
        </div>
      ))}
      <div className="flex gap-2">
        <Button type="button" variant="outline" onClick={() => setRows([...rows, blank()])}>{t("addVariant")}</Button>
        <Button className="ml-auto" disabled={busy}>{product ? t("save") : t("create")}</Button>
        {onCancel && <Button type="button" variant="ghost" onClick={onCancel}>{t("cancel")}</Button>}
      </div>
    </form>
  );
}
