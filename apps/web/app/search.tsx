"use client";
import { debounce, parseAsString, useQueryState } from "nuqs";
import { useTranslations } from "next-intl";
import { Input } from "@shop/ui/components/input";

export function Search() {
  const t = useTranslations("home");
  // shallow: false faz o Server Component buscar de novo
  const [q, setQ] = useQueryState("q", parseAsString.withDefault("").withOptions({ shallow: false, limitUrlUpdates: debounce(300) }));
  return <Input type="search" value={q} onChange={(e) => setQ(e.target.value || null)} maxLength={100} placeholder={t("search")} aria-label={t("search")} />;
}
