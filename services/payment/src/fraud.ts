import { sql } from "drizzle-orm";
import type { Tx } from "@shop/platform";

export type Limits = { maxAmountCents: number; maxAttemptsPerHour: number; maxDeclinesPerDay: number };

/**
 * Regras próprias, antes de chamar o provedor. Complementam a análise de risco do
 * Stripe (Radar) e do Mercado Pago, não a substituem. Devolve o motivo do bloqueio.
 */
export async function checkFraud(tx: Tx, limits: Limits, p: { orderId: string; userId: string; amountCents: number }) {
  if (p.amountCents > limits.maxAmountCents) return "antifraude: valor acima do limite";
  // um pedido por vez por usuário, para pedidos simultâneos não furarem o limite
  await tx.execute(sql`SELECT pg_advisory_xact_lock(3, hashtext(${p.userId}))`);
  const { rows } = await tx.execute(sql`SELECT
      count(*) FILTER (WHERE attempted_at > now() - interval '1 hour')::int AS attempts,
      count(*) FILTER (WHERE decline_reason = 'recusado')::int AS declines
    FROM payments WHERE user_id = ${p.userId} AND order_id <> ${p.orderId} AND attempted_at > now() - interval '1 day'`);
  const r = rows[0] as { attempts: number; declines: number };
  if (r.declines >= limits.maxDeclinesPerDay) return "antifraude: muitas recusas";
  if (r.attempts >= limits.maxAttemptsPerHour) return "antifraude: muitas tentativas";
  return null;
}
