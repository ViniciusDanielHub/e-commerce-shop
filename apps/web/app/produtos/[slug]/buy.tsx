"use client";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { api, money, type Variant } from "@/lib/api";

export function Buy({ variants }: { variants: Variant[] }) {
  const [id, setId] = useState(variants[0]?.id ?? "");
  const add = useMutation({ mutationFn: () => api("/cart/items", { method: "PUT", body: JSON.stringify({ variantId: id, quantity: 1 }) }) });
  return (
    <div className="flex items-center gap-3">
      <select value={id} onChange={(e) => setId(e.target.value)} aria-label="Opção">
        {variants.map((v) => <option key={v.id} value={v.id}>{v.name} - {money(v.priceCents)}</option>)}
      </select>
      <button className="primary" disabled={add.isPending} onClick={() => add.mutate()}>Adicionar ao carrinho</button>
      <span role="status">{add.isSuccess ? "Adicionado" : add.error?.message}</span>
    </div>
  );
}
