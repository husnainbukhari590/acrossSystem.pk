// The order update form's logic, kept free of React so it can be tested on its own: what counts as a change, what
// may be saved, and the payload that is sent (only the fields that changed — a form loaded a while ago must never
// overwrite something another admin has since entered). Pure: no database, no framework.

import { allowedNextStatuses, type OrderStatusValue, type PaymentStatusValue } from "../order-flow";
import type { OrderUpdatePayload } from "./order-schema";

/** The editable fields as the server last reported them. */
export type OrderBaseline = {
  status: OrderStatusValue;
  courierName: string;
  trackingNumber: string;
  paymentStatus: PaymentStatusValue;
  whatsappVerified: boolean;
};

/** What is on screen: the baseline plus the one-off "yes, return the items to stock" confirmation. */
export type OrderFormValues = OrderBaseline & { confirmRestock: boolean };

export function baselineFrom(o: {
  orderStatus: OrderStatusValue;
  courierName: string | null;
  trackingNumber: string | null;
  paymentStatus: PaymentStatusValue;
  whatsappVerified: boolean;
}): OrderBaseline {
  return {
    status: o.orderStatus,
    courierName: o.courierName ?? "",
    trackingNumber: o.trackingNumber ?? "",
    paymentStatus: o.paymentStatus,
    whatsappVerified: o.whatsappVerified,
  };
}

export const valuesFrom = (b: OrderBaseline): OrderFormValues => ({ ...b, confirmRestock: false });

const same = (a: string, b: string) => a.trim() === b.trim();

/** The statuses to offer: where the order is now, then every move the server would accept. */
export function statusChoices(b: OrderBaseline): OrderStatusValue[] {
  return [b.status, ...allowedNextStatuses(b.status)];
}

export const movesToRto = (b: OrderBaseline, v: OrderFormValues): boolean => v.status === "RTO" && b.status !== "RTO";

export function isDirty(b: OrderBaseline, v: OrderFormValues): boolean {
  return (
    v.status !== b.status ||
    !same(v.courierName, b.courierName) ||
    !same(v.trackingNumber, b.trackingNumber) ||
    v.paymentStatus !== b.paymentStatus ||
    v.whatsappVerified !== b.whatsappVerified
  );
}

/** Save is offered once something changed — and, for the irreversible RTO move, once it has been confirmed. */
export const canSave = (b: OrderBaseline, v: OrderFormValues): boolean => isDirty(b, v) && (!movesToRto(b, v) || v.confirmRestock);

/** Only what changed, plus the status the admin was looking at. */
export function buildUpdate(orderId: string, b: OrderBaseline, v: OrderFormValues): OrderUpdatePayload {
  const p: OrderUpdatePayload = { orderId, expectedStatus: b.status };
  if (v.status !== b.status) p.status = v.status;
  if (!same(v.courierName, b.courierName)) p.courierName = v.courierName; // blank clears it (the schema turns "" into null)
  if (!same(v.trackingNumber, b.trackingNumber)) p.trackingNumber = v.trackingNumber;
  if (v.paymentStatus !== b.paymentStatus) p.paymentStatus = v.paymentStatus;
  if (v.whatsappVerified !== b.whatsappVerified) p.whatsappVerified = v.whatsappVerified;
  if (movesToRto(b, v)) p.confirmRestock = v.confirmRestock;
  return p;
}

/** The words for the RTO warning: how many pieces go back on the shelf. */
export function restockSummary(items: readonly { quantity: number }[]): { units: number; lines: number } {
  return { units: items.reduce((sum, i) => sum + i.quantity, 0), lines: items.length };
}

/** Success message after a save. */
export function savedMessage(
  statusBefore: OrderStatusValue,
  after: { orderStatus: OrderStatusValue; restocked: boolean; restockedUnits: number },
  labelOf: (s: OrderStatusValue) => string,
): string {
  if (after.restocked) {
    return `Order marked “${labelOf(after.orderStatus)}”. ${after.restockedUnits.toLocaleString("en-PK")} ${after.restockedUnits === 1 ? "unit is" : "units are"} back in stock.`;
  }
  if (after.orderStatus !== statusBefore) return `Order moved to “${labelOf(after.orderStatus)}”.`;
  return "Changes saved.";
}
