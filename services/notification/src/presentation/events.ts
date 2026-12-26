import type { Handlers } from "@shop/platform";
import type { Mailer } from "../application/ports.ts";
import { cancelled, paid, refunded, shipped } from "../domain/messages.ts";

export const notificationEventHandlers = (send: Mailer): Handlers => ({
  "order.paid": (_tx, d) => send(paid(d)),
  "order.cancelled": (_tx, d) => send(cancelled(d)),
  "order.refunded": (_tx, d) => send(refunded(d)),
  "shipment.shipped": (_tx, d) => send(shipped(d)),
});
