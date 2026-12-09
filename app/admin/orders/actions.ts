"use server";

import { revalidatePath } from "next/cache";
import { issuesToFieldErrors } from "@/lib/admin/form-errors";
import { denyUnlessAdmin } from "@/lib/admin/guard";
import { revalidateStorefront } from "@/lib/admin/revalidate";
import { orderUpdateSchema } from "@/lib/admin/order-schema";
import type { OrderSnapshot } from "@/lib/admin/order-types";
import { OrderError, applyOrderUpdate } from "@/lib/admin/orders";
import { savedMessage } from "@/lib/admin/order-form-model";
import { ORDER_STATUS_LABEL } from "@/lib/constants";

export type UpdateOrderResult =
  | { ok: true; message: string; snapshot: OrderSnapshot }
  | { ok: false; message: string; fieldErrors?: Record<string, string> };

/**
 * Saves a status change and/or courier, tracking, payment and WhatsApp edits — all in one transaction. The payload is
 * untrusted: it is fully re-validated here, whatever the form already checked. Moving to RTO puts the items back in stock.
 */
export async function updateOrderAction(raw: unknown): Promise<UpdateOrderResult> {
  const denied = await denyUnlessAdmin();
  if (denied) return denied;

  const parsed = orderUpdateSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, message: "Please fix the highlighted fields.", fieldErrors: issuesToFieldErrors(parsed.error) };
  }

  try {
    const snapshot = await applyOrderUpdate(parsed.data);
    if (snapshot.restocked) revalidateStorefront(); // stock came back → availability on the storefront
    revalidatePath("/admin/orders");
    revalidatePath(`/admin/orders/${snapshot.orderNumber}`);
    return { ok: true, message: savedMessage(parsed.data.expectedStatus, snapshot, (s) => ORDER_STATUS_LABEL[s] ?? s), snapshot };
  } catch (e) {
    if (e instanceof OrderError) return { ok: false, message: e.message };
    console.error("updateOrderAction failed", e);
    return { ok: false, message: "Something went wrong and these changes may not have been saved. Reload the page to see the order as it is now, then try again." };
  }
}
