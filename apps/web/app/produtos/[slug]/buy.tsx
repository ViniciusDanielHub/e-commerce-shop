"use client";
import { useMutation } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { parseAsString, useQueryState } from "nuqs";
import { Button } from "@shop/ui/components/button";
import { NativeSelect } from "@shop/ui/components/native-select";
import { api, type Variant } from "@/lib/api";
import { useMoney } from "@/lib/money";

export function Buy({ variants }: { variants: Variant[] }) {
  const t = useTranslations("product");
  const money = useMoney();
  // a variação fica na URL, para o link compartilhado abrir na mesma opção
  const [selected, setSelected] = useQueryState("variant", parseAsString);
  const id = variants.find((v) => v.id === selected)?.id ?? variants[0]?.id ?? "";
  const add = useMutation({ mutationFn: () => api("/cart/items", { method: "PUT", body: JSON.stringify({ variantId: id, quantity: 1 }) }) });
  return (
    <div className="flex flex-wrap items-center gap-3">
      <NativeSelect value={id} onChange={(e) => setSelected(e.target.value)} aria-label={t("option")}>
        {variants.map((v) => <option key={v.id} value={v.id}>{v.name} - {money(v.priceCents)}</option>)}
      </NativeSelect>
      <Button disabled={add.isPending} onClick={() => add.mutate()}>{t("add")}</Button>
      <span role="status">{add.isSuccess ? t("added") : add.error?.message}</span>
    </div>
  );
}
