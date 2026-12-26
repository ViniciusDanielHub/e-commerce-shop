"use client";
import { useTranslations } from "next-intl";

export type Report = {
  summary: { orders: number; paid: number; cancelled: number; refunded: number; revenueCents: number };
  daily: { day: string; paid: number; revenueCents: number }[];
  topVariants: { variantId: string; quantity: number }[];
};

export function Analytics({ report, error, money, variantName }: {
  report?: Report; error?: string; money: (cents: number) => string; variantName: (id: string) => string;
}) {
  const t = useTranslations("admin");
  if (error) return <p role="alert" className="text-destructive">{error}</p>;
  if (!report) return null;
  const s = report.summary;
  const cards = [[t("revenue"), money(s.revenueCents)], [t("orders"), s.orders], [t("PAID"), s.paid], [t("CANCELLED"), s.cancelled], [t("REFUNDED"), s.refunded]];
  return (
    <div className="space-y-4">
      <p>{t("period")}</p>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {cards.map(([label, value]) => (
          <div key={label} className="rounded-xl border p-3"><dt>{label}</dt><dd className="text-xl font-bold">{value}</dd></div>
        ))}
      </dl>
      <h2 className="font-semibold">{t("daily")}</h2>
      {report.daily.map((d) => <p key={d.day} className="flex justify-between border-b"><span>{d.day} ({d.paid})</span><span>{money(d.revenueCents)}</span></p>)}
      <h2 className="font-semibold">{t("topSelling")}</h2>
      {report.topVariants.map((v) => <p key={v.variantId} className="flex justify-between border-b"><span>{variantName(v.variantId)}</span><span>{v.quantity}</span></p>)}
    </div>
  );
}
