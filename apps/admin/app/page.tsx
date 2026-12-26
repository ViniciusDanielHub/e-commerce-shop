"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent } from "react";

type Variant = { id: string; name: string; priceCents: number };
type Product = { id: string; slug: string; name: string; description: string; variants: Variant[] };
type Stock = { variantId: string; onHand: number; reserved: number };
type Order = { id: string; status: string; email: string; totalCents: number };
type Shipment = { orderId: string; email: string; cep: string; status: string; trackingCode: string | null };

async function api<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const res = await fetch(`/api${path}`, { method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message ?? "erro");
  return data as T;
}
const money = (c: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(c / 100);
const fields = (e: FormEvent<HTMLFormElement>) => {
  e.preventDefault();
  return Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
};

export default function Admin() {
  const qc = useQueryClient();
  const options = { retry: false, refetchInterval: 5000 };
  const orders = useQuery({ queryKey: ["orders"], queryFn: () => api<Order[]>("/admin/orders"), ...options });
  const products = useQuery({ queryKey: ["products"], queryFn: () => api<Product[]>("/admin/products"), ...options });
  const stock = useQuery({ queryKey: ["stock"], queryFn: () => api<Stock[]>("/admin/stock"), ...options });
  const shipments = useQuery({ queryKey: ["shipments"], queryFn: () => api<Shipment[]>("/admin/shipments"), ...options });
  const run = useMutation({
    mutationFn: (a: { path: string; method: string; body: unknown }) => api(a.path, a.method, a.body),
    onSuccess: () => qc.invalidateQueries(),
  });
  const send = (path: string, method: string, body: unknown) => run.mutate({ path, method, body });

  if (orders.error)
    return (
      <form className="flex max-w-sm flex-col gap-3" onSubmit={(e) => send("/auth/sign-in/email", "POST", fields(e))}>
        <h1 className="text-2xl font-bold">Painel</h1>
        <p>{orders.error.message}</p>
        <input name="email" type="email" placeholder="E-mail" required />
        <input name="password" type="password" placeholder="Senha" required />
        <button className="primary">Entrar</button>
        <p role="alert">{run.error?.message}</p>
      </form>
    );

  return (
    <>
      <p role="alert" className="text-red-700">{run.error?.message}</p>
      <section>
        <h2 className="text-xl font-bold">Produtos e estoque</h2>
        {products.data?.flatMap((p) => p.variants.map((v) => {
          const s = stock.data?.find((x) => x.variantId === v.id);
          return (
            <form key={v.id} className="flex items-center gap-2 py-1"
              onSubmit={(e) => send(`/admin/stock/${v.id}`, "PUT", { onHand: Number(fields(e).onHand) })}>
              <span className="mr-auto">{p.name} ({v.name}) - {money(v.priceCents)} - reservado: {s?.reserved ?? 0}</span>
              <input key={s?.onHand} name="onHand" type="number" min={0} defaultValue={s?.onHand ?? 0} aria-label="Estoque" className="w-24" />
              <button className="primary">Salvar estoque</button>
            </form>
          );
        }))}
      </section>
      <form className="flex flex-wrap gap-2" onSubmit={(e) => {
        const f = fields(e);
        send("/admin/products", "POST", { slug: f.slug, name: f.name, description: f.description,
          variants: [{ name: f.variant, priceCents: Math.round(Number(f.price) * 100) }] });
      }}>
        <h2 className="w-full text-xl font-bold">Novo produto</h2>
        <input name="name" placeholder="Nome" required />
        <input name="slug" placeholder="slug-do-produto" required pattern="[a-z0-9\-]{2,80}" />
        <input name="description" placeholder="Descrição" />
        <input name="variant" placeholder="Variação (ex.: Única)" required />
        <input name="price" type="number" step="0.01" min="0.01" placeholder="Preço (R$)" required />
        <button className="primary">Criar</button>
      </form>
      <section>
        <h2 className="text-xl font-bold">Envios</h2>
        {shipments.data?.map((s) => (
          <form key={s.orderId} className="flex items-center gap-2 py-1"
            onSubmit={(e) => send(`/admin/shipments/${s.orderId}/ship`, "POST", fields(e))}>
            <span className="mr-auto">{s.email} - CEP {s.cep}</span>
            {s.status === "shipped" ? <span>Enviado: {s.trackingCode}</span>
              : <><input name="trackingCode" placeholder="Rastreio" required minLength={3} /><button className="primary">Enviar</button></>}
          </form>
        ))}
      </section>
      <section>
        <h2 className="text-xl font-bold">Pedidos</h2>
        {orders.data?.map((o) => <p key={o.id}>{o.id.slice(0, 8)} - {o.email} - {money(o.totalCents)} - {o.status}</p>)}
      </section>
    </>
  );
}
