"use server";

import { InventoryError, placeOrder, quoteOrder, type Quote } from "@/lib/inventory";
import { normalizePkPhone } from "@/lib/phone";
import { checkoutSchema, couponCodeSchema, fieldErrorsFrom, orderLinesSchema } from "@/lib/validators";

export type CheckoutState =
  | { status: "idle" }
  | { status: "error"; message?: string; fieldErrors?: Record<string, string> }
  | { status: "success"; orderNumber: string };

export type QuoteResult = { ok: true; quote: Quote } | { ok: false; message: string };

/** Authoritative price/availability quote for the checkout summary (read-only). */
export async function quoteAction(items: unknown, couponCode?: string): Promise<QuoteResult> {
  const lines = orderLinesSchema.safeParse(items);
  const coupon = couponCodeSchema.safeParse(couponCode);
  if (!lines.success || !coupon.success) return { ok: false, message: "We couldn't read your bag. Please refresh the page." };
  try {
    return { ok: true, quote: await quoteOrder({ items: lines.data, couponCode: coupon.data }) };
  } catch (e) {
    if (e instanceof InventoryError) return { ok: false, message: e.message };
    console.error("quoteAction failed", e);
    return { ok: false, message: "We couldn't price your bag right now. Please try again." };
  }
}

/** Guest checkout. Everything is re-validated and re-priced on the server. */
export async function placeOrderAction(formData: FormData): Promise<CheckoutState> {
  const raw = Object.fromEntries(formData);
  let items: unknown;
  try {
    items = JSON.parse(String(raw.items ?? "[]"));
  } catch {
    return { status: "error", message: "We couldn't read your bag. Please refresh the page and try again." };
  }

  const parsed = checkoutSchema.safeParse({
    ...raw,
    notes: typeof raw.notes === "string" ? raw.notes : undefined,
    couponCode: typeof raw.couponCode === "string" && raw.couponCode ? raw.couponCode : undefined,
    items,
  });
  if (!parsed.success) {
    const fieldErrors = fieldErrorsFrom(parsed.error);
    return {
      status: "error",
      fieldErrors,
      message: fieldErrors.items ?? "Please fix the highlighted fields.",
    };
  }
  const d = parsed.data;

  try {
    const order = await placeOrder({
      customer: {
        name: d.name,
        phone: normalizePkPhone(d.phone)!, // validated above
        email: d.email || undefined,
        city: d.city,
        address: d.address,
        notes: d.notes || undefined,
      },
      paymentMethod: d.paymentMethod,
      items: d.items,
      couponCode: d.couponCode,
    });
    return { status: "success", orderNumber: order.orderNumber };
  } catch (e) {
    if (e instanceof InventoryError) return { status: "error", message: e.message };
    console.error("placeOrderAction failed", e);
    return { status: "error", message: "Something went wrong while placing your order. Please try again." };
  }
}
