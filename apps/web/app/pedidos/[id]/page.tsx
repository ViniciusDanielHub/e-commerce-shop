"use client";
import { useQuery } from "@tanstack/react-query";
import { useParams } from "next/navigation";
import { api, money, type Order } from "@/lib/api";

const label = { PENDING: "Processando…", PAID: "Pago", CANCELLED: "Cancelado (sem estoque ou pagamento recusado)" };

export default function Page() {
  const { id } = useParams<{ id: string }>();
  const q = useQuery({
    queryKey: ["order", id], queryFn: () => api<Order>(`/orders/${id}`),
    refetchInterval: (s) => (s.state.data?.status === "PENDING" ? 1000 : false),
  });
  if (!q.data) return <p>{q.error?.message ?? "Carregando…"}</p>;
  return <div><h1 className="text-2xl font-bold">{label[q.data.status]}</h1><p>Total: {money(q.data.totalCents)}</p></div>;
}
