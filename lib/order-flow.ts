// The order lifecycle as plain data plus pure rules. lib/inventory.ts enforces it on the server and the admin UI
// uses the very same functions to offer only the moves the server will accept, so the two can't disagree.
// Pure: no database, no framework.

import { ORDER_FLOW, ORDER_STATUS_LABEL } from "./constants";

/** Happy path first, then RTO — the order the admin's status tabs and menus use. */
export const ORDER_STATUSES = [...ORDER_FLOW, "RTO"] as const;
export type OrderStatusValue = (typeof ORDER_STATUSES)[number];

export const PAYMENT_STATUSES = ["PENDING", "PAID", "FAILED", "REFUNDED"] as const;
export type PaymentStatusValue = (typeof PAYMENT_STATUSES)[number];

export const PAYMENT_METHODS = ["COD", "ONLINE"] as const;
export type PaymentMethodValue = (typeof PAYMENT_METHODS)[number];

export const isOrderStatus = (v: unknown): v is OrderStatusValue => typeof v === "string" && (ORDER_STATUSES as readonly string[]).includes(v);
export const isPaymentStatus = (v: unknown): v is PaymentStatusValue => typeof v === "string" && (PAYMENT_STATUSES as readonly string[]).includes(v);
export const isPaymentMethod = (v: unknown): v is PaymentMethodValue => typeof v === "string" && (PAYMENT_METHODS as readonly string[]).includes(v);

const label = (s: OrderStatusValue) => ORDER_STATUS_LABEL[s] ?? s;

/**
 * Why an order can't move `from` → `to`, or null when it can. Forward-only along the happy path (steps may be
 * skipped); RTO is reachable from any live state — including Delivered, for a return — and doubles as
 * cancellation, since the schema has no separate CANCELLED status. RTO is final.
 */
export function transitionError(from: OrderStatusValue, to: OrderStatusValue): string | null {
  if (from === to) return null;
  if (from === "RTO") return "A returned (RTO) order is final.";
  if (to !== "RTO" && ORDER_FLOW.indexOf(to) <= ORDER_FLOW.indexOf(from)) {
    return `Cannot move an order from “${label(from)}” back to “${label(to)}”.`;
  }
  return null;
}

/** Every status an order can move to from `from` (never includes `from` itself). */
export function allowedNextStatuses(from: OrderStatusValue): OrderStatusValue[] {
  return ORDER_STATUSES.filter((to) => to !== from && transitionError(from, to) === null);
}

/** Shown to whoever lost a race (stale page, two admins, double click). */
export const STALE_ORDER_MESSAGE = "This order was updated by someone else. Refresh the page and try again.";
