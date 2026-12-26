"use client";
import { useRouter } from "next/navigation";
import { useLocale } from "next-intl";
import { NativeSelect } from "./native-select";

export function LocaleSwitcher({ label }: { label: string }) {
  const router = useRouter();
  return (
    <NativeSelect aria-label={label} value={useLocale()} onChange={(e) => {
      document.cookie = `locale=${e.target.value}; path=/; max-age=31536000; samesite=lax`;
      router.refresh();
    }}>
      <option value="pt-BR">Português</option>
      <option value="en">English</option>
    </NativeSelect>
  );
}
