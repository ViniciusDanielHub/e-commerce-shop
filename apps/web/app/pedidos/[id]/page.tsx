"use client";
import { useQuery } from "@tanstack/react-query";
import { useParams } from "next/navigation";
import { useEffect, useRef } from "react";
import { stripeFor, type Config } from "../../carrinho/payment";
import { api, money, type Order } from "@/lib/api";

const label = { PENDING: "Processando…", PAID: "Pago", CANCELLED: "Cancelado (sem estoque ou pagamento recusado)" };

export default function Page() {
  const { id } = useParams<{ id: string }>();
  const q = useQuery({
    queryKey: ["order", id], queryFn: () => api<Order>(`/orders/${id}`),
    refetchInterval: (s) => (s.state.data?.status === "PENDING" ? 1000 : false),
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

  if (!q.data) return <p>{q.error?.message ?? "Carregando…"}</p>;
  return <div><h1 className="text-2xl font-bold">{label[q.data.status]}</h1><p>Total: {money(q.data.totalCents)}</p></div>;
}
