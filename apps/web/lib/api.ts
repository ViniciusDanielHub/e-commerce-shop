export type Variant = { id: string; name: string; priceCents: number };
export type Product = { id: string; slug: string; name: string; description: string; variants: Variant[] };
export type CartItem = { variantId: string; quantity: number };
export type Order = { id: string; status: "PENDING" | "PAID" | "CANCELLED"; totalCents: number };

export const money = (cents: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(cents / 100);

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`/api${path}`, { ...init, headers: { "content-type": "application/json", ...init.headers } });
  const body = await res.json().catch(() => ({}));
  if (res.status === 401 && !path.startsWith("/auth")) location.href = "/entrar";
  if (!res.ok) throw new Error(body.message ?? "erro");
  return body as T;
}

/** Somente no servidor (Server Components). */
export async function catalog<T>(path: string): Promise<T | null> {
  const res = await fetch(`${process.env.GATEWAY_URL ?? "http://localhost:4000"}/v1${path}`, { cache: "no-store" });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error("catálogo indisponível");
  return res.json();
}
