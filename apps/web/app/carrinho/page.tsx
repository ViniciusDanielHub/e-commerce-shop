"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button } from "@shop/ui/components/button";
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
  const { cep, setCep, service, setService, keyFor, done } = useCheckout();
  const qc = useQueryClient();
  const config = useQuery({ queryKey: ["payment-config"], queryFn: () => api<Config>("/payments/config") });
  // flag "checkout": o gateway também recusa o pedido; aqui só evitamos mostrar o formulário
  const features = useQuery({ queryKey: ["features"], queryFn: () => api<{ checkout: boolean }>("/features"), refetchInterval: 30_000 });
  const cart = useQuery({ queryKey: ["cart"], queryFn: () => api<CartItem[]>("/cart") });
  const products = useQuery({ queryKey: ["products"], queryFn: () => api<Product[]>("/products") });
  const byId = new Map(products.data?.flatMap((p) => p.variants.map((v) => [v.id, { ...v, product: p.name }] as const)));
  const items = cart.data ?? [];
  const gone = products.data ? items.filter((i) => !byId.has(i.variantId)) : [];
  const quote = useQuery({
    queryKey: ["quote", cep, items], enabled: cep.length === 8 && items.length > 0 && !!products.data && !gone.length, retry: false,
    queryFn: () => api<{ options: { id: string; name: string; priceCents: number; days: number }[] }>(
      "/shipping/quote", { method: "POST", body: JSON.stringify({ cep, items }) }),
  });
  // sem escolha (ou escolha que sumiu): a mais barata, que vem primeiro
  const option = quote.data?.options.find((o) => o.id === service) ?? quote.data?.options[0];

  const set = useMutation({
    mutationFn: (i: CartItem) => api("/cart/items", { method: "PUT", body: JSON.stringify(i) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["cart"] }),
  });
  const checkout = useMutation({
    mutationFn: (p: Payment) => api<Order>("/orders", {
      method: "POST", headers: { "idempotency-key": keyFor(JSON.stringify([items, cep, option!.id])) },
      body: JSON.stringify({ items, cep, shippingOption: option!.id, shippingCents: option!.priceCents, ...p }),
    }),
    onError: () => qc.invalidateQueries({ queryKey: ["quote"] }),
    onSuccess: (o) => { done(); router.push(`/pedidos/${o.id}`); },
  });

  const itemsCents = items.reduce((n, i) => n + (byId.get(i.variantId)?.priceCents ?? 0) * i.quantity, 0);

  if (cart.isPending) return <p>{t("loading")}</p>;
  if (!items.length) return <p>{t("empty")}</p>;
  return (
    <div className="space-y-4">
      {items.map((i) => (
        <div key={i.variantId} className="flex items-center gap-3">
          <span className="mr-auto">{byId.has(i.variantId) ? `${byId.get(i.variantId)!.product} (${byId.get(i.variantId)!.name})` : t("unavailable")}</span>
          {products.data && !byId.has(i.variantId) && <Button size="sm" variant="outline" onClick={() => set.mutate({ variantId: i.variantId, quantity: 0 })}>{t("remove")}</Button>}
          <Input type="number" min={0} max={99} className="w-20" aria-label={t("quantity")} value={i.quantity}
            onChange={(e) => set.mutate({ variantId: i.variantId, quantity: Number(e.target.value) })} />
          <span>{money((byId.get(i.variantId)?.priceCents ?? 0) * i.quantity)}</span>
        </div>
      ))}
      <Label>{t("cep")}
        <Input inputMode="numeric" className="w-32" value={cep} onChange={(e) => setCep(e.target.value)} />
      </Label>
      {quote.isFetching && <p>{t("quoting")}</p>}
      <p role="alert">{quote.error?.message}</p>
      {quote.data && (
        <fieldset className="space-y-2">
          <legend className="mb-2 font-medium">{t("shippingOptions")}</legend>
          {quote.data.options.map((o) => (
            <label key={o.id} className="bg-card flex items-center gap-3 rounded-md border p-3">
              <input type="radio" name="shipping" checked={o.id === option?.id} onChange={() => setService(o.id)} />
              <span className="mr-auto">{o.name} - {t("days", { days: o.days })}</span>
              <span>{money(o.priceCents)}</span>
            </label>
          ))}
        </fieldset>
      )}
      {features.data?.checkout === false ? <p role="status">{t("checkoutOff")}</p> : option && config.data && products.data ? (
        <>
          <p className="font-semibold">{t("total", { price: money(itemsCents + option.priceCents) })}</p>
          <PaymentForm config={config.data} amountCents={itemsCents + option.priceCents}
            busy={checkout.isPending} onPay={(p) => checkout.mutateAsync(p).catch(() => {})} />
        </>
      ) : <p>{t("needCep")}</p>}
      <p role="alert">{checkout.error?.message}</p>
    </div>
  );
}
