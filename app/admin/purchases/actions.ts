"use server";

import { revalidatePath } from "next/cache";
import { issuesToFieldErrors } from "@/lib/admin/form-errors";
import { denyUnlessAdmin } from "@/lib/admin/guard";
import { revalidateStorefront } from "@/lib/admin/revalidate";
import { purchaseInputSchema, type PurchaseInput } from "@/lib/admin/purchase-schema";
import type { BookedPurchase, PurchasePreview, PurchaseProduct } from "@/lib/admin/purchase-types";
import { PurchaseError, bookPurchase, previewPurchase, searchPurchaseProducts } from "@/lib/admin/purchases";

type Failure = { ok: false; message: string; fieldErrors?: Record<string, string> };

/** The payload is untrusted: it is fully re-validated here, whatever the form already checked. */
function validate(raw: unknown): { ok: true; input: PurchaseInput } | Failure {
  const parsed = purchaseInputSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, message: "Please fix the highlighted fields.", fieldErrors: issuesToFieldErrors(parsed.error) };
  return { ok: true, input: parsed.data };
}

export type PreviewPurchaseResult = { ok: true; preview: PurchasePreview } | Failure;

/** The "check before recording" step: validates and shows each variant's live before/after. Writes nothing. */
export async function previewPurchaseAction(raw: unknown): Promise<PreviewPurchaseResult> {
  const denied = await denyUnlessAdmin();
  if (denied) return denied;
  const v = validate(raw);
  if (!v.ok) return v;
  try {
    return { ok: true, preview: await previewPurchase(v.input) };
  } catch (e) {
    if (e instanceof PurchaseError) return { ok: false, message: e.message, fieldErrors: e.fieldErrors };
    console.error("previewPurchaseAction failed", e);
    return { ok: false, message: "Something went wrong while checking this purchase. Nothing was recorded — please try again." };
  }
}

export type RecordPurchaseResult = { ok: true; booked: BookedPurchase } | Failure;

/** Books the lot: stock up, cost price rolled, ledger row written — atomically, and safe to retry. */
export async function recordPurchaseAction(raw: unknown): Promise<RecordPurchaseResult> {
  const denied = await denyUnlessAdmin();
  if (denied) return denied;
  const v = validate(raw);
  if (!v.ok) return v;
  try {
    const booked = await bookPurchase(v.input);
    if (!booked.replayed) revalidateStorefront(); // stock changed → in-stock badges and availability
    revalidatePath("/admin/purchases"); // the ledger below the form
    return { ok: true, booked };
  } catch (e) {
    if (e instanceof PurchaseError) return { ok: false, message: e.message, fieldErrors: e.fieldErrors };
    console.error("recordPurchaseAction failed", e);
    return { ok: false, message: "Something went wrong and this purchase may not have been recorded. It is safe to try again — the same lot can't be added twice. If you're unsure, check the ledger below first." };
  }
}

export type SearchProductsResult = { ok: true; products: PurchaseProduct[] } | { ok: false; message: string };

/** Typeahead for the "add a product" box. Needs at least 2 characters. */
export async function searchPurchaseProductsAction(query: unknown): Promise<SearchProductsResult> {
  const denied = await denyUnlessAdmin();
  if (denied) return denied;
  if (typeof query !== "string") return { ok: true, products: [] };
  try {
    return { ok: true, products: await searchPurchaseProducts(query) };
  } catch (e) {
    console.error("searchPurchaseProductsAction failed", e);
    return { ok: false, message: "Search failed. Please try again." };
  }
}
