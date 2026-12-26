"use client";
import { useQuery } from "@tanstack/react-query";
import { useParams } from "next/navigation";
import { useEffect, useRef } from "react";
import { stripeFor, type Config } from "../../carrinho/payment";
import { api, type Order } from "@/lib/api";
import { useTranslations } from "next-intl";
import { useMoney } from "@/lib/money";

export default function Page() {
  const t = useTranslations("order");
  const money = useMoney();
  const { id } = useParams<{ id: string }>();
  const q = useQuery({
    queryKey: ["order", id], queryFn: () => api<Order>(`/orders/${id}`),
    refetchInterval: (s) => (s.state.data?.status === "PENDING" ? 1000 : s.state.data?.status === "REFUNDING" ? 5000 : false),
  });
  // Stripe com 3-D Secure: o banco pede uma confirmação no navegador
  const pending = q.data?.status === "PENDING";
  const config = useQuery({ queryKey: ["payment-config"], queryFn: () => api<Config>("/payments/config") });
  const payment = useQuery({
    queryKey: ["payment", id], enabled: pending && config.data?.provider === "stripe", retry: true,
    queryFn: () => api<{ clientSecret: string | null }>(`/payments/${id}`),
    refetchInterval: (s) => (s.state.data?.clientSecret ? false : 1000),
  });
  const secret = payment.data?.clientSecret;
  const asked = useRef("");
  useEffect(() => {
    if (!pending || !secret || asked.current === secret) return;
    asked.current = secret;
    stripeFor(config.data!.publicKey).then((s) => s?.handleNextAction({ clientSecret: secret }));
  }, [pending, secret, config.data]);

  if (!q.data) return <p>{q.error?.message ?? t("loading")}</p>;
  return <div><h1 className="text-2xl font-bold">{t(q.data.status)}</h1><p>{t("total", { price: money(q.data.totalCents) })}</p></div>;
}
