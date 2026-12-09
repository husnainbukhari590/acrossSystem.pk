"use server";

import { findOrderForTracking } from "@/lib/queries";
import { fieldErrorsFrom, trackOrderSchema } from "@/lib/validators";

export type TrackedOrder = NonNullable<Awaited<ReturnType<typeof findOrderForTracking>>>;
export type TrackState =
  | { status: "idle" }
  | { status: "error"; message: string; fieldErrors?: Record<string, string> }
  | { status: "found"; order: Omit<TrackedOrder, "createdAt"> & { createdAt: string } };

export async function trackOrderAction(formData: FormData): Promise<TrackState> {
  const parsed = trackOrderSchema.safeParse({
    orderNumber: String(formData.get("orderNumber") ?? ""),
    phone: String(formData.get("phone") ?? ""),
  });
  if (!parsed.success) {
    return { status: "error", message: "Please check the highlighted fields.", fieldErrors: fieldErrorsFrom(parsed.error) };
  }
  try {
    const order = await findOrderForTracking(parsed.data.orderNumber, parsed.data.phone);
    // Same message whether the number or the phone is wrong — don't reveal which orders exist.
    if (!order) return { status: "error", message: "We couldn't find an order matching those details." };
    return { status: "found", order: { ...order, createdAt: order.createdAt.toISOString() } };
  } catch (e) {
    console.error("trackOrderAction failed", e);
    return { status: "error", message: "Something went wrong. Please try again." };
  }
}
