"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Input } from "@shop/ui/components/input";
import { Label } from "@shop/ui/components/label";
import { useCheckout } from "@/lib/checkout-store";
import { useMoney } from "@/lib/money";
import { api, type CartItem, type Order, type Product } from "@/lib/api";
import { PaymentForm, type Config, type Payment } from "./payment";

export default function Cart() {
  const router = useRouter();
  const t = useTranslations("cart");
  const money = useMoney();
  const { cep, setCep, keyFor, done } = useCheckout();
  const qc = useQueryClient();
  const config = useQuery({ queryKey: ["payment-config"], queryFn: () => api<Config>("/payments/config") });
  const cart = useQuery({ queryKey: ["cart"], queryFn: () => api<CartItem[]>("/cart") });
  const products = useQuery({ queryKey: ["products"], queryFn: () => api<Product[]>("/products") });
  const byId = new Map(products.data?.flatMap((p) => p.variants.map((v) => [v.id, { ...v, product: p.name }] as const)));
  const items = cart.data ?? [];
  const units = items.reduce((n, i) => n + i.quantity, 0);
  const quote = useQuery({
    queryKey: ["quote", cep, units], enabled: cep.length === 8 && units > 0,
    queryFn: () => api<{ priceCents: number; days: number }>(`/shipping/quote?cep=${cep}&units=${units}`),
  });

  const set = useMutation({
    mutationFn: (i: CartItem) => api("/cart/items", { method: "PUT", body: JSON.stringify(i) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["cart"] }),
  });
  const checkout = useMutation({
    mutationFn: (p: Payment) => api<Order>("/orders", { method: "POST", headers: { "idempotency-key": keyFor(JSON.stringify([items, cep])) }, body: JSON.stringify({ items, cep, ...p }) }),
    onSuccess: (o) => { done(); router.push(`/pedidos/${o.id}`); },
  });

  const itemsCents = items.reduce((n, i) => n + (byId.get(i.variantId)?.priceCents ?? 0) * i.quantity, 0);

  if (cart.isPending) return <p>{t("loading")}</p>;
  if (!items.length) return <p>{t("empty")}</p>;
  return (
    <div className="space-y-4">
      {items.map((i) => (
        <div key={i.variantId} className="flex items-center gap-3">
          <span className="mr-auto">{byId.get(i.variantId)?.product} ({byId.get(i.variantId)?.name})</span>
          <Input type="number" min={0} max={99} className="w-20" aria-label={t("quantity")} value={i.quantity}
            onChange={(e) => set.mutate({ variantId: i.variantId, quantity: Number(e.target.value) })} />
          <span>{money((byId.get(i.variantId)?.priceCents ?? 0) * i.quantity)}</span>
        </div>
      ))}
      <Label>{t("cep")}
        <Input inputMode="numeric" className="w-32" value={cep} onChange={(e) => setCep(e.target.value)} />
      </Label>
      {quote.data && <p>{t("shipping", { price: money(quote.data.priceCents), days: quote.data.days })}</p>}
      {quote.data && config.data && products.data ? (
        <>
          <p className="font-semibold">{t("total", { price: money(itemsCents + quote.data.priceCents) })}</p>
          <PaymentForm config={config.data} amountCents={itemsCents + quote.data.priceCents}
            busy={checkout.isPending} onPay={(p) => checkout.mutateAsync(p).catch(() => {})} />
        </>
      ) : <p>{t("needCep")}</p>}
      <p role="alert">{checkout.error?.message}</p>
    </div>
  );
}
