"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { parseAsStringLiteral, useQueryState } from "nuqs";
import { Badge } from "@shop/ui/components/badge";
import { Button } from "@shop/ui/components/button";
import { Input } from "@shop/ui/components/input";
import { Label } from "@shop/ui/components/label";
import { LocaleSwitcher } from "@shop/ui/components/locale-switcher";
import { NativeSelect } from "@shop/ui/components/native-select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@shop/ui/components/tabs";

type Variant = { id: string; name: string; priceCents: number };
type Product = { id: string; slug: string; name: string; description: string; imageUrl: string | null; variants: Variant[] };
type Stock = { variantId: string; onHand: number; reserved: number };
const STATUSES = ["PENDING", "PAID", "CANCELLED", "REFUNDING", "REFUNDED"] as const;
const TABS = ["products", "shipments", "orders"] as const;
type Order = { id: string; status: (typeof STATUSES)[number]; email: string; totalCents: number; refundFailed: boolean };
type Shipment = { orderId: string; email: string; cep: string; status: string; trackingCode: string | null };

async function api<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const res = await fetch(`/api${path}`, { method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message ?? "erro");
  return data as T;
}
const fields = (e: FormEvent<HTMLFormElement>) => {
  e.preventDefault();
  return Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
};

export default function Admin() {
  const qc = useQueryClient();
  const t = useTranslations("admin");
  const format = useFormatter();
  const money = (c: number) => format.number(c / 100, { style: "currency", currency: "BRL" });
  const [tab, setTab] = useQueryState("tab", parseAsStringLiteral(TABS).withDefault("products"));
  const [status, setStatus] = useQueryState("status", parseAsStringLiteral(STATUSES));
  const [refunding, setRefunding] = useState("");
  const options = { retry: false, refetchInterval: 5000 };
  const orders = useQuery({ queryKey: ["orders"], queryFn: () => api<Order[]>("/admin/orders"), ...options });
  const products = useQuery({ queryKey: ["products"], queryFn: () => api<Product[]>("/admin/products"), ...options });
  const stock = useQuery({ queryKey: ["stock"], queryFn: () => api<Stock[]>("/admin/stock"), ...options });
  const shipments = useQuery({ queryKey: ["shipments"], queryFn: () => api<Shipment[]>("/admin/shipments"), ...options });
  const run = useMutation({
    mutationFn: (a: { path: string; method: string; body: unknown }) => api(a.path, a.method, a.body),
    onSuccess: () => qc.invalidateQueries(),
  });
  const upload = useMutation({
    mutationFn: async ({ id, file }: { id: string; file: File }) => {
      const res = await fetch(`/api/admin/products/${id}/image`, { method: "PUT", headers: { "content-type": file.type }, body: file });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).message ?? `erro ${res.status}`);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["products"] }),
  });
  const send = (path: string, method: string, body: unknown) => run.mutate({ path, method, body });

  if (orders.error)
    return (
      <form className="flex max-w-sm flex-col gap-3" onSubmit={(e) => send("/auth/sign-in/email", "POST", fields(e))}>
        <h1 className="text-2xl font-bold">{t("title")}</h1>
        <p>{orders.error.message}</p>
        <Input name="email" type="email" placeholder={t("email")} aria-label={t("email")} required />
        <Input name="password" type="password" placeholder={t("password")} aria-label={t("password")} required />
        <Button>{t("signIn")}</Button>
        <p role="alert">{run.error?.message}</p>
      </form>
    );

  return (
    <>
      <header className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">{t("title")}</h1>
        <LocaleSwitcher label={t("language")} />
      </header>
      <p role="alert" className="text-destructive">{run.error?.message ?? upload.error?.message}</p>
      <Tabs value={tab} onValueChange={(v) => setTab(v as (typeof TABS)[number])}>
        <TabsList>{TABS.map((x) => <TabsTrigger key={x} value={x}>{t(x)}</TabsTrigger>)}</TabsList>

        <TabsContent value="products">
          {upload.isSuccess && <p role="status">{t("uploaded")}</p>}
          {products.data?.map((p) => (
            <section key={p.id} className="bg-card space-y-2 rounded-xl border p-4">
              <div className="flex flex-wrap items-center gap-3">
                {p.imageUrl ? <img src={p.imageUrl} alt="" className="size-14 rounded-md object-cover" /> : <div className="bg-accent size-14 rounded-md" />}
                <h2 className="mr-auto font-semibold">{p.name}</h2>
                <Input type="file" accept="image/jpeg,image/png,image/webp" className="w-64" disabled={upload.isPending}
                  aria-label={t("image", { name: p.name })}
                  onChange={(e) => { const file = e.target.files?.[0]; if (file) upload.mutate({ id: p.id, file }); e.target.value = ""; }} />
              </div>
              {p.variants.map((v) => {
                const item = stock.data?.find((x) => x.variantId === v.id);
                return (
                  <form key={v.id} className="flex items-center gap-2"
                    onSubmit={(e) => send(`/admin/stock/${v.id}`, "PUT", { onHand: Number(fields(e).onHand) })}>
                    <span className="mr-auto">{v.name} - {money(v.priceCents)} - {t("reserved", { count: item?.reserved ?? 0 })}</span>
                    <Input key={item?.onHand} name="onHand" type="number" min={0} defaultValue={item?.onHand ?? 0} aria-label={t("stock")} className="w-24" />
                    <Button size="sm">{t("saveStock")}</Button>
                  </form>
                );
              })}
            </section>
          ))}
          <form className="flex flex-wrap gap-2" onSubmit={(e) => {
            const f = fields(e);
            send("/admin/products", "POST", { slug: f.slug, name: f.name, description: f.description,
              variants: [{ name: f.variant, priceCents: Math.round(Number(f.price) * 100) }] });
          }}>
            <h2 className="w-full text-xl font-bold">{t("newProduct")}</h2>
            <Input className="w-48" name="name" placeholder={t("name")} required />
            <Input className="w-48" name="slug" placeholder={t("slug")} required pattern="[a-z0-9\-]{2,80}" />
            <Input className="w-48" name="description" placeholder={t("description")} />
            <Input className="w-48" name="variant" placeholder={t("variant")} required />
            <Input className="w-32" name="price" type="number" step="0.01" min="0.01" placeholder={t("price")} required />
            <Button>{t("create")}</Button>
          </form>
        </TabsContent>

        <TabsContent value="shipments">
          {shipments.data?.map((s) => (
            <form key={s.orderId} className="flex items-center gap-2"
              onSubmit={(e) => send(`/admin/shipments/${s.orderId}/ship`, "POST", fields(e))}>
              <span className="mr-auto">{s.email} - CEP {s.cep}</span>
              {s.status === "shipped" ? <Badge variant="secondary">{t("shipped", { code: s.trackingCode ?? "" })}</Badge>
                : <><Input className="w-48" name="trackingCode" placeholder={t("tracking")} required minLength={3} /><Button size="sm">{t("ship")}</Button></>}
            </form>
          ))}
        </TabsContent>

        <TabsContent value="orders">
          <NativeSelect aria-label={t("filter")} value={status ?? ""} onChange={(e) => setStatus((e.target.value || null) as Order["status"] | null)}>
            <option value="">{t("all")}</option>
            {STATUSES.map((x) => <option key={x} value={x}>{t(x)}</option>)}
          </NativeSelect>
          {orders.data?.filter((o) => !status || o.status === status).map((o) => (
            <div key={o.id} className="flex flex-wrap items-center gap-2 border-b pb-2">
              <span className="mr-auto">{o.id.slice(0, 8)} - {o.email} - {money(o.totalCents)}</span>
              {o.refundFailed && <Badge variant="destructive">{t("refundFailed")}</Badge>}
              <Badge variant="outline">{t(o.status)}</Badge>
              {o.status === "PAID" && refunding !== o.id && <Button size="sm" variant="outline" onClick={() => setRefunding(o.id)}>{t("refund")}</Button>}
              {o.status === "PAID" && refunding === o.id && (
                <form className="flex w-full items-center justify-end gap-2" onSubmit={(e) => {
                  send(`/admin/orders/${o.id}/refund`, "POST", { restock: fields(e).restock === "on" });
                  setRefunding("");
                }}>
                  <Label><input type="checkbox" name="restock" />{t("restock")}</Label>
                  <Button size="sm" variant="destructive">{t("confirm", { price: money(o.totalCents) })}</Button>
                  <Button size="sm" type="button" variant="ghost" onClick={() => setRefunding("")}>{t("back")}</Button>
                </form>
              )}
            </div>
          ))}
        </TabsContent>
      </Tabs>
    </>
  );
}
