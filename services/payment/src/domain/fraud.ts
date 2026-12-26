export type Limits = { maxAmountCents: number; maxAttemptsPerHour: number; maxDeclinesPerDay: number };
export type History = { attempts: number; declines: number };

/*
 * Regras próprias, antes de chamar o provedor. Complementam a análise de risco do
 * Stripe (Radar) e do Mercado Pago, não a substituem. Devolvem o motivo do bloqueio.
 */
export const checkAmount = (limits: Limits, amountCents: number) =>
  amountCents > limits.maxAmountCents ? "antifraude: valor acima do limite" : null;

export function checkHistory(limits: Limits, h: History) {
  if (h.declines >= limits.maxDeclinesPerDay) return "antifraude: muitas recusas";
  if (h.attempts >= limits.maxAttemptsPerHour) return "antifraude: muitas tentativas";
  return null;
}
