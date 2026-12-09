// Everything the Orders screens accept from the outside, defined once: the update payload the admin form sends
// (checked in the browser AND again in the server action) and the list filter read from the URL. Pure: no database,
// no framework.

import { z } from "zod";
import {
  ORDER_STATUSES,
  PAYMENT_STATUSES,
  isOrderStatus,
  isPaymentMethod,
  isPaymentStatus,
  transitionError,
  type OrderStatusValue,
  type PaymentMethodValue,
  type PaymentStatusValue,
} from "../order-flow";
import { cleanSearchText } from "../search-text";
import { parsePktDate } from "./time-range";

export const ORDER_LIMITS = { courierMax: 60, trackingMax: 60, searchMax: 80 } as const;
export const ORDER_PAGE_SIZE = 25;

// ───────────────────────────── Update payload ─────────────────────────────

const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

/** Optional free text: left out = leave as is, blank = clear it (null), otherwise the trimmed text. */
const optionalLine = (label: string, max: number) =>
  z
    .string({ error: `${label} must be text` })
    .trim()
    .max(max, `${label} is too long (max ${max} characters)`)
    .refine((v) => !CONTROL_CHARS.test(v), `${label} contains characters that can't be used`)
    .transform((v) => (v === "" ? null : v))
    .optional();

/**
 * What the form sends: only the fields the admin actually changed, plus the status they were looking at
 * (`expectedStatus`) so a stale page can't push an order somewhere the admin never saw.
 */
export const orderUpdateSchema = z
  .object({
    orderId: z.string({ error: "Missing order" }).min(1, "Missing order").max(64, "Missing order"),
    expectedStatus: z.enum(ORDER_STATUSES, { error: "Unknown order status" }),
    status: z.enum(ORDER_STATUSES, { error: "Unknown order status" }).optional(),
    courierName: optionalLine("Courier", ORDER_LIMITS.courierMax),
    trackingNumber: optionalLine("Tracking number", ORDER_LIMITS.trackingMax),
    paymentStatus: z.enum(PAYMENT_STATUSES, { error: "Unknown payment status" }).optional(),
    whatsappVerified: z.boolean({ error: "Invalid WhatsApp flag" }).optional(),
    /** Must be true when the change is a move to RTO — the one irreversible step. */
    confirmRestock: z.boolean().optional(),
  })
  .superRefine((p, ctx) => {
    const add = (path: string, message: string) => ctx.addIssue({ code: "custom", path: [path], message });

    const to = p.status;
    const moving = to !== undefined && to !== p.expectedStatus;
    if (moving) {
      const problem = transitionError(p.expectedStatus, to);
      if (problem) add("status", problem);
      else if (to === "RTO" && p.confirmRestock !== true) add("confirmRestock", "Tick the box to confirm the items go back into stock.");
    }

    const changes = moving || p.courierName !== undefined || p.trackingNumber !== undefined || p.paymentStatus !== undefined || p.whatsappVerified !== undefined;
    if (!changes) add("form", "Nothing to save — change something first.");
  });

export type OrderUpdatePayload = z.input<typeof orderUpdateSchema>;
export type OrderUpdateInput = z.output<typeof orderUpdateSchema>;

// ───────────────────────────── List filter ─────────────────────────────

export type OrderFilter = {
  status: OrderStatusValue | "";
  method: PaymentMethodValue | "";
  pay: PaymentStatusValue | "";
  q: string;
  /** "YYYY-MM-DD" in Pakistan time, inclusive — or "". */
  from: string;
  to: string;
  page: number;
};

const first = (v: string | string[] | undefined): string => (Array.isArray(v) ? (v[0] ?? "") : (v ?? ""));

/** Never trusts the URL: unknown values are dropped, a reversed date range is put right. */
export function parseOrderFilter(sp: Record<string, string | string[] | undefined>): OrderFilter {
  const status = first(sp.status);
  const method = first(sp.method);
  const pay = first(sp.pay);
  let from = first(sp.from);
  let to = first(sp.to);
  if (!parsePktDate(from)) from = "";
  if (!parsePktDate(to)) to = "";
  if (from && to && from > to) [from, to] = [to, from];
  const raw = first(sp.page).trim();
  const n = /^\d{1,5}$/.test(raw) ? Number(raw) : 1;
  return {
    status: isOrderStatus(status) ? status : "",
    method: isPaymentMethod(method) ? method : "",
    pay: isPaymentStatus(pay) ? pay : "",
    q: cleanSearchText(first(sp.q), ORDER_LIMITS.searchMax),
    from,
    to,
    page: n >= 1 && n <= 10_000 ? n : 1,
  };
}

/** The URL for a filter (omitting everything that is at its default), used by the tabs and the pager. */
export function orderListHref(f: Partial<OrderFilter>, override: Partial<OrderFilter> = {}): string {
  const m = { ...f, ...override };
  const q = new URLSearchParams();
  if (m.status) q.set("status", m.status);
  if (m.method) q.set("method", m.method);
  if (m.pay) q.set("pay", m.pay);
  if (m.q) q.set("q", m.q);
  if (m.from) q.set("from", m.from);
  if (m.to) q.set("to", m.to);
  if (m.page && m.page > 1) q.set("page", String(m.page));
  const s = q.toString();
  return `/admin/orders${s ? `?${s}` : ""}`;
}
