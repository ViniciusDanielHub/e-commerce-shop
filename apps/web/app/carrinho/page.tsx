"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { api, money, type CartItem, type Order, type Product } from "@/lib/api";
import { PaymentForm, type Config, type Payment } from "./payment";

export default function Cart() {
  const router = useRouter();
  const qc = useQueryClient();
  const config = useQuery({ queryKey: ["payment-config"], queryFn: () => api<Config>("/payments/config") });
  const [cep, setCep] = useState("");
  const cart = useQuery({ queryKey: ["cart"], queryFn: () => api<CartItem[]>("/cart") });
  const products = useQuery({ queryKey: ["products"], queryFn: () => api<Product[]>("/products") });
  const byId = new Map(products.data?.flatMap((p) => p.variants.map((v) => [v.id, { ...v, product: p.name }] as const)));
  const items = cart.data ?? [];
  // mesma tentativa de compra = mesma chave (clique duplo não duplica o pedido)
  const signature = JSON.stringify([items, cep]);
  const units = items.reduce((n, i) => n + i.quantity, 0);
  const quote = useQuery({
    queryKey: ["quote", cep, units], enabled: cep.length === 8 && units > 0,
    queryFn: () => api<{ priceCents: number; days: number }>(`/shipping/quote?cep=${cep}&units=${units}`),
  });
  const key = useMemo(() => crypto.randomUUID(), [signature]);

  const set = useMutation({
    mutationFn: (i: CartItem) => api("/cart/items", { method: "PUT", body: JSON.stringify(i) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["cart"] }),
  });
  const checkout = useMutation({
    mutationFn: (p: Payment) => api<Order>("/orders", { method: "POST", headers: { "idempotency-key": key }, body: JSON.stringify({ items, cep, ...p }) }),
    onSuccess: (o) => router.push(`/pedidos/${o.id}`),
  });

  const itemsCents = items.reduce((n, i) => n + (byId.get(i.variantId)?.priceCents ?? 0) * i.quantity, 0);

  if (cart.isPending) return <p>Carregando…</p>;
  if (!items.length) return <p>Seu carrinho está vazio.</p>;
  return (
    <div className="space-y-4">
      {items.map((i) => (
        <div key={i.variantId} className="flex items-center gap-3">
          <span className="mr-auto">{byId.get(i.variantId)?.product} ({byId.get(i.variantId)?.name})</span>
          <input type="number" min={0} max={99} className="w-20" aria-label="Quantidade" value={i.quantity}
            onChange={(e) => set.mutate({ variantId: i.variantId, quantity: Number(e.target.value) })} />
          <span>{money((byId.get(i.variantId)?.priceCents ?? 0) * i.quantity)}</span>
        </div>
      ))}
      <label className="block">CEP{" "}
        <input inputMode="numeric" maxLength={8} value={cep} onChange={(e) => setCep(e.target.value.replace(/\D/g, ""))} />
      </label>
      {quote.data && <p>Frete: {money(quote.data.priceCents)} ({quote.data.days} dias úteis)</p>}
      {quote.data && config.data && products.data ? (
        <>
          <p className="font-semibold">Total: {money(itemsCents + quote.data.priceCents)}</p>
          <PaymentForm config={config.data} amountCents={itemsCents + quote.data.priceCents}
            busy={checkout.isPending} onPay={(p) => checkout.mutateAsync(p).catch(() => {})} />
        </>
      ) : <p>Informe o CEP para pagar.</p>}
      <p role="alert">{checkout.error?.message}</p>
    </div>
  );
}
