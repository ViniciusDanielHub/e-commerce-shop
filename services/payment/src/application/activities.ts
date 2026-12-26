import type { PaymentActivities } from "@shop/contracts";
import { checkAmount, checkHistory, type Limits } from "../domain/fraud.ts";
import type { Gateway, PaymentRepository, PaymentTx } from "./ports.ts";

/** Se o evento do pedido ainda não chegou, o erro faz o Temporal tentar de novo. */
async function lock(tx: PaymentTx, orderId: string) {
  const p = await tx.lock(orderId);
  if (!p) throw new Error("pagamento ainda não registrado");
  return p;
}

export function paymentActivities(repo: PaymentRepository, { charge, cancel = async () => true, refund }: Gateway, limits?: Limits): PaymentActivities {
  return {
    chargeOrder: (orderId) => repo.transaction(async (tx) => {
      const p = await lock(tx, orderId);
      if (p.status !== "created") return p.status;
      const blocked = limits && (checkAmount(limits, p.amountCents) ?? checkHistory(limits, await tx.history(p.userId, orderId)));
      const r = blocked ? { status: "failed" as const, ref: null, clientSecret: undefined }
        : await charge({ orderId, amountCents: p.amountCents, token: p.token, email: p.email, card: p.card ?? undefined });
      const declineReason = blocked || (r.status === "failed" ? "recusado" : null);
      await tx.saveCharge(orderId, { ...r, declineReason });
      return r.status;
    }),

    expireCharge: (orderId) => repo.transaction(async (tx) => {
      const p = await lock(tx, orderId);
      if (p.status === "succeeded" || p.status === "failed") return p.status;
      if (p.status === "pending" && !(await cancel(p.providerRef))) return "pending";
      await tx.expire(orderId);
      return "failed";
    }),

    refundCharge: (orderId) => repo.transaction(async (tx) => {
      const p = await lock(tx, orderId);
      if (p.status !== "succeeded") return "failed";
      if (p.refundStatus === "succeeded") return "succeeded";
      const r = await refund({ ref: p.providerRef, key: `refund_${orderId}_${p.refundAttempt}`, refundRef: p.refundRef ?? undefined });
      // recusado: esquece a referência e troca a chave, para uma nova tentativa do lojista
      const failed = r.status === "failed";
      await tx.saveRefund(orderId, r.status, failed ? null : r.ref, failed);
      return r.status;
    }),
  };
}
