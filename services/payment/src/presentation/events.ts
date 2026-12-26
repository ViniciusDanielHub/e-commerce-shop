import type { Handlers, Tx } from "@shop/platform";
import type { PaymentIntake } from "../application/ports.ts";

/** Guarda o token até o workflow pedir a cobrança. Ele não vai para o histórico do Temporal. */
export const paymentEventHandlers = (intake: (tx: Tx) => PaymentIntake): Handlers => ({
  "order.created": (tx, { orderId, totalCents, paymentToken, userId, email, card }) =>
    intake(tx).register({ orderId, amountCents: totalCents, token: paymentToken, userId, email, card }),
});
