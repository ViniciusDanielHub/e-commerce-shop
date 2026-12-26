import { WorkflowNotFoundError, type Client } from "@temporalio/client";
import { WorkflowExecutionAlreadyStartedError } from "@temporalio/common";
import type { Item } from "@shop/contracts";

export type Orchestrator = {
  checkout(orderId: string, items: Item[]): Promise<void>;
  refund(orderId: string, restock: boolean): Promise<void>;
  paymentResult(orderId: string, status: "succeeded" | "failed"): Promise<void>;
};

export const temporalOrchestrator = (client: Client, timeoutSeconds: number, taskQueue = "order"): Orchestrator => ({
  async checkout(orderId, items) {
    try {
      await client.workflow.start("checkoutWorkflow", {
        taskQueue, workflowId: `checkout-${orderId}`, args: [{ orderId, items, timeoutSeconds }],
        workflowIdReusePolicy: "REJECT_DUPLICATE", // um checkout por pedido, mesmo se o evento voltar
      });
    } catch (e) {
      if (!(e instanceof WorkflowExecutionAlreadyStartedError)) throw e;
    }
  },
  async refund(orderId, restock) {
    await client.workflow.start("refundWorkflow", {
      taskQueue, workflowId: `refund-${orderId}`, args: [{ orderId, restock }],
      workflowIdConflictPolicy: "USE_EXISTING",
    });
  },
  async paymentResult(orderId, status) {
    try {
      await client.workflow.getHandle(`checkout-${orderId}`).signal("paymentResult", status);
    } catch (e) {
      if (!(e instanceof WorkflowNotFoundError)) throw e; // já terminou
    }
  },
});
