// Purchase form — pure state model (no React, no DOM): adding products, row edits, live previews, warnings,
// payload building and mapping server errors back onto rows. Numbers stay strings while the admin types.

import { nextCostPrice, type CostingMethod } from "../purchase-costing";
import type { PurchaseFormPayload } from "./purchase-schema";
import type { PurchaseProduct, PurchaseVariantRow } from "./purchase-types";

export type RowState = { qty: string; unitCost: string };
export type Block = { product: PurchaseProduct; rows: Record<string, RowState> };

export type FormState = {
  requestId: string;
  lotTitle: string;
  supplierName: string;
  invoiceNumber: string;
  purchaseDate: string;
  notes: string;
  costing: CostingMethod;
  blocks: Block[];
};

/** v4 UUID. `crypto.randomUUID` only exists in secure contexts, so fall back for plain-HTTP dev hosts. */
export function uuidv4(): string {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === "function") return c.randomUUID();
  const b = new Uint8Array(16);
  if (c && typeof c.getRandomValues === "function") c.getRandomValues(b);
  else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
  b[6] = (b[6]! & 0x0f) | 0x40; // version 4
  b[8] = (b[8]! & 0x3f) | 0x80; // variant 10xx
  const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** "" or only zeros = "not part of this lot": the admin only types quantities for what actually arrived. */
export const isBlankQty = (s: string): boolean => /^\s*0*\s*$/.test(s);

/** A whole, non-negative number from what was typed; NaN for anything else (decimals, signs, exponents, words). */
export function wholeNumber(s: string): number {
  const t = s.trim();
  return /^\d{1,15}$/.test(t) ? Number(t) : Number.NaN;
}

export const variantLabel = (v: Pick<PurchaseVariantRow, "colorName" | "size">): string => `${v.colorName} / ${v.size}`;

export function emptyForm(o: { today: string; supplierName?: string; requestId?: string }): FormState {
  return {
    requestId: o.requestId ?? uuidv4(),
    lotTitle: "",
    supplierName: o.supplierName ?? "",
    invoiceNumber: "",
    purchaseDate: o.today,
    notes: "",
    costing: "WEIGHTED_AVERAGE",
    blocks: [],
  };
}

// ───────────────────────────── Products & rows ─────────────────────────────

/** Adds a product's variants as blank rows (unit cost pre-filled with the current cost price). No-op if already added. */
export function addProduct(s: FormState, product: PurchaseProduct): FormState {
  if (s.blocks.some((b) => b.product.id === product.id)) return s;
  const rows: Record<string, RowState> = {};
  for (const v of product.variants) rows[v.id] = { qty: "", unitCost: String(v.costPrice) };
  return { ...s, blocks: [...s.blocks, { product, rows }] };
}

export function removeProduct(s: FormState, productId: string): FormState {
  return { ...s, blocks: s.blocks.filter((b) => b.product.id !== productId) };
}

export function setRow(s: FormState, productId: string, variantId: string, patch: Partial<RowState>): FormState {
  return {
    ...s,
    blocks: s.blocks.map((b) => {
      if (b.product.id !== productId || !b.rows[variantId]) return b;
      return { ...b, rows: { ...b.rows, [variantId]: { ...b.rows[variantId], ...patch } } };
    }),
  };
}

/** One factory price for the whole product ("every size cost Rs. 640"). */
export function applyUnitCost(s: FormState, productId: string, value: string): FormState {
  return {
    ...s,
    blocks: s.blocks.map((b) => {
      if (b.product.id !== productId) return b;
      const rows: Record<string, RowState> = {};
      for (const [id, r] of Object.entries(b.rows)) rows[id] = { ...r, unitCost: value };
      return { ...b, rows };
    }),
  };
}

export type EnteredLine = { product: PurchaseProduct; variant: PurchaseVariantRow; row: RowState };

/** The rows that are part of the lot (a quantity was typed), in on-screen order. */
export function enteredLines(s: FormState): EnteredLine[] {
  const out: EnteredLine[] = [];
  for (const b of s.blocks) {
    for (const v of b.product.variants) {
      const row = b.rows[v.id];
      if (row && !isBlankQty(row.qty)) out.push({ product: b.product, variant: v, row });
    }
  }
  return out;
}

// ───────────────────────────── Previews & warnings ─────────────────────────────

export type LinePreview = { qty: number; unitCost: number; lineTotal: number; stockAfter: number; costAfter: number };

/** What recording this row would do, using the figures the page loaded. The server recomputes from locked rows. */
export function previewLine(v: PurchaseVariantRow, row: RowState, costing: CostingMethod): LinePreview | null {
  if (isBlankQty(row.qty)) return null;
  const qty = wholeNumber(row.qty);
  const unitCost = wholeNumber(row.unitCost);
  if (!Number.isFinite(qty) || qty < 1 || !Number.isFinite(unitCost)) return null;
  return { qty, unitCost, lineTotal: qty * unitCost, stockAfter: v.stockQty + qty, costAfter: nextCostPrice(costing, v.stockQty, v.costPrice, qty, unitCost) };
}

export function totals(s: FormState): { lines: number; units: number; cost: number } {
  let units = 0;
  let cost = 0;
  const lines = enteredLines(s);
  for (const l of lines) {
    const qty = wholeNumber(l.row.qty);
    const unitCost = wholeNumber(l.row.unitCost);
    if (Number.isFinite(qty)) units += qty;
    if (Number.isFinite(qty) && Number.isFinite(unitCost)) cost += qty * unitCost;
  }
  return { lines: lines.length, units, cost };
}

// ───────────────────────────── Payload & errors ─────────────────────────────

/**
 * The untrusted payload for the server action. `variantAt[i]` is the variant of `items[i]`, so an error
 * path like "items.3.qtyAdded" can be shown next to the right row.
 */
export function buildPayload(s: FormState): { payload: PurchaseFormPayload; variantAt: string[] } {
  const lines = enteredLines(s);
  return {
    variantAt: lines.map((l) => l.variant.id),
    payload: {
      requestId: s.requestId,
      lotTitle: s.lotTitle,
      supplierName: s.supplierName,
      invoiceNumber: s.invoiceNumber,
      purchaseDate: s.purchaseDate,
      notes: s.notes,
      costing: s.costing,
      items: lines.map((l) => ({ variantId: l.variant.id, qtyAdded: wholeNumber(l.row.qty), unitCost: wholeNumber(l.row.unitCost) })),
    },
  };
}

export type RowErrors = { qty?: string; unitCost?: string; variant?: string };

/** Splits flat field errors into form-level ones and per-row ones (keyed by variant id). */
export function mapErrors(fieldErrors: Record<string, string>, variantAt: string[]): { top: Record<string, string>; rows: Record<string, RowErrors> } {
  const top: Record<string, string> = {};
  const rows: Record<string, RowErrors> = {};
  for (const [key, message] of Object.entries(fieldErrors)) {
    const m = /^items\.(\d+)\.(qtyAdded|unitCost|variantId)$/.exec(key);
    const variantId = m ? variantAt[Number(m[1])] : undefined;
    if (!m || !variantId) {
      top[key] = message;
      continue;
    }
    const r = (rows[variantId] ??= {});
    if (m[2] === "qtyAdded") r.qty ??= message;
    else if (m[2] === "unitCost") r.unitCost ??= message;
    else r.variant ??= message;
  }
  return { top, rows };
}
