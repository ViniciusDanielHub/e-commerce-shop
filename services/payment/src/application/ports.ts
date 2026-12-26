import type { Card, EventMap, EventType, Outcome } from "@shop/contracts";
import type { History } from "../domain/fraud.ts";
import type { Payment } from "../domain/payment.ts";

export type Status = Outcome;
/** `clientSecret`: o banco pediu autenticação (3-D Secure) e o navegador precisa concluir. */
export type Charge = { status: Status; ref: string; clientSecret?: string };
export type ChargeInput = { orderId: string; amountCents: number; token: string; email?: string; card?: Card };
export type Provider = (input: ChargeInput) => Promise<Charge>;
/** Tenta cancelar uma cobrança pendente. `false` = não deu (pode já ter sido paga). */
export type Cancel = (ref: string) => Promise<boolean>;
/** Estorno total. Com `refundRef`, só consulta o estorno já criado. */
export type Refund = (input: { ref: string; key: string; refundRef?: string }) => Promise<{ status: Status; ref: string | null }>;
export type Gateway = { charge: Provider; cancel?: Cancel; refund: Refund };

export type NewPayment = { orderId: string; amountCents: number; token: string; userId: string; email: string; card?: Card };
export type ChargeResult = { status: Status; ref: string | null; clientSecret?: string; declineReason: string | null };
export type PaymentState = { status: Status; clientSecret: string | null };

export interface PaymentIntake {
  register(payment: NewPayment): Promise<void>;
}

export interface PaymentTx extends PaymentIntake {
  /** Trava a linha do pagamento até o fim da transação. */
  lock(orderId: string): Promise<Payment | undefined>;
  lockByRef(ref: string): Promise<Pick<Payment, "orderId" | "status"> | undefined>;
  /** Trava o usuário e conta as tentativas recentes, sem este pedido. */
  history(userId: string, excludeOrderId: string): Promise<History>;
  /** Apaga token e documento, que deixam de ser necessários. */
  saveCharge(orderId: string, result: ChargeResult): Promise<void>;
  expire(orderId: string): Promise<void>;
  saveRefund(orderId: string, status: Status, ref: string | null, newAttempt: boolean): Promise<void>;
  /** `false` se o webhook já foi processado. */
  registerWebhook(id: string): Promise<boolean>;
  settle(ref: string, status: "succeeded" | "failed"): Promise<void>;
  emit<K extends EventType>(type: K, data: EventMap[K]): Promise<void>;
}

export interface PaymentRepository {
  transaction<T>(work: (tx: PaymentTx) => Promise<T>): Promise<T>;
  findForUser(orderId: string, userId: string): Promise<PaymentState | undefined>;
}
