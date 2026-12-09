// What the printed shipping label says, decided in one place and tested on its own. Pure: no database, no framework.

import type { PaymentMethodValue, PaymentStatusValue } from "../order-flow";
import { normalizePkPhone } from "../phone";
import type { OrderLine } from "./order-types";

/** Physical label size (a standard 4 × 6 inch thermal / A6-ish sticker). */
export const LABEL_SIZE = { width: "100mm", height: "150mm" } as const;

/** More than this many lines and the label says "+ N more" instead of overflowing the sticker. */
export const LABEL_MAX_LINES = 6;

export type LabelPayment = {
  kind: "COLLECT" | "PREPAID" | "NOT_PAYABLE" | "UNCONFIRMED";
  /** Big text in the box. */
  headline: string;
  /** Rupees the courier must collect — only for COLLECT. */
  amount: number | null;
  /** Small text under the headline. */
  note: string;
};

/**
 * The one thing a courier must not get wrong: do they collect cash or not?
 *  - COD that isn't settled → collect the full total.
 *  - Anything already paid (or refunded) → collect nothing.
 *  - An online order whose payment isn't confirmed → say so, rather than print "prepaid" for an unpaid parcel.
 */
export function labelPayment(o: { paymentMethod: PaymentMethodValue; paymentStatus: PaymentStatusValue; totalAmount: number }): LabelPayment {
  if (o.paymentStatus === "REFUNDED") return { kind: "NOT_PAYABLE", headline: "DO NOT COLLECT", amount: null, note: "Payment refunded" };
  if (o.paymentStatus === "PAID") {
    return { kind: o.paymentMethod === "ONLINE" ? "PREPAID" : "NOT_PAYABLE", headline: o.paymentMethod === "ONLINE" ? "PREPAID" : "PAID", amount: null, note: "Do not collect any cash" };
  }
  if (o.paymentMethod === "COD") return { kind: "COLLECT", headline: "CASH ON DELIVERY", amount: o.totalAmount, note: "Collect on delivery" };
  return { kind: "UNCONFIRMED", headline: "PAYMENT NOT CONFIRMED", amount: null, note: "Online payment has not been marked paid" };
}

export function labelItems(items: readonly OrderLine[], max: number = LABEL_MAX_LINES): { shown: OrderLine[]; moreLines: number; moreUnits: number } {
  const shown = items.slice(0, max);
  const rest = items.slice(max);
  return { shown, moreLines: rest.length, moreUnits: rest.reduce((sum, i) => sum + i.quantity, 0) };
}

/** Opens a chat with the customer's WhatsApp number (checkout asks for it). Null when the stored number isn't a valid mobile. */
export function whatsappHref(phone: string): string | null {
  const local = normalizePkPhone(phone);
  return local ? `https://wa.me/92${local.slice(1)}` : null;
}
