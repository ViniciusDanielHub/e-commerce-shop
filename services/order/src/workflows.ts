/**
 * Código determinístico: sem I/O, relógio ou aleatoriedade fora das APIs do Temporal.
 * Ao mudar a ordem das atividades com workflows em andamento, use `patched()`.
 */
import { condition, defineSignal, proxyActivities, setHandler, sleep } from "@temporalio/workflow";
import type { InventoryActivities, Item, OrderActivities, PaymentActivities } from "@shop/contracts";

// sem limite de tentativas: desistir de uma cobrança ou estorno sem saber o resultado é perigoso
const options = { startToCloseTimeout: "30s", retry: { initialInterval: "1s", maximumInterval: "1m" } } as const;
const order = proxyActivities<OrderActivities>({ ...options, taskQueue: "order" });
const inventory = proxyActivities<InventoryActivities>({ ...options, taskQueue: "inventory" });
const payment = proxyActivities<PaymentActivities>({ ...options, taskQueue: "payment" });

/** Enviado quando o webhook do provedor confirma ou recusa a cobrança. */
export const paymentResult = defineSignal<["succeeded" | "failed"]>("paymentResult");

export async function checkoutWorkflow(input: { orderId: string; items: Item[]; timeoutSeconds: number }) {
  const { orderId, items, timeoutSeconds } = input;
  let confirmed: "succeeded" | "failed" | undefined;
  setHandler(paymentResult, (s) => { confirmed = s; });

  if (!(await inventory.reserveStock(orderId, items))) {
    await payment.expireCharge(orderId); // apaga o token sem cobrar
    await order.cancelOrder(orderId);
    return "sem estoque";
  }

  let status = await payment.chargeOrder(orderId);
  while (status === "pending") { // 3-D Secure ou análise do provedor
    if (await condition(() => confirmed !== undefined, timeoutSeconds * 1000)) status = confirmed!;
    else status = await payment.expireCharge(orderId); // o pagamento decide: cancela ou mantém
  }

  if (status === "succeeded") {
    await inventory.commitStock(orderId);
    await order.markPaid(orderId);
    return "pago";
  }
  await inventory.releaseStock(orderId); // compensação
  await order.cancelOrder(orderId);
  return "cancelado";
}

export async function refundWorkflow({ orderId, restock }: { orderId: string; restock: boolean }) {
  let status = await payment.refundCharge(orderId);
  for (let wait = 30; status === "pending"; wait = Math.min(wait * 2, 3600)) {
    await sleep(wait * 1000);
    status = await payment.refundCharge(orderId);
  }
  if (status === "failed") {
    await order.failRefund(orderId);
    return "recusado";
  }
  if (restock) await inventory.restock(orderId);
  await order.completeRefund(orderId);
  return "reembolsado";
}
