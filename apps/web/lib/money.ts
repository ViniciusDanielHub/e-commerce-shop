"use client";
import { useFormatter } from "next-intl";

/** Os preços são sempre em reais; o idioma muda só a formatação. */
export function useMoney() {
  const format = useFormatter();
  return (cents: number) => format.number(cents / 100, { style: "currency", currency: "BRL" });
}
