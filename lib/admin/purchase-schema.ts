// The one definition of "a valid purchase lot" — used by the admin form (to check before the review step)
// AND the server action, so both apply exactly the same rules. Also home to the Pakistan-time date helpers
// for purchase dates and the ledger's date filter. Pure: no database, no framework.

import { z } from "zod";
import { COSTING_METHODS } from "../purchase-costing";
import { cleanSearchText } from "../search-text";
import { parsePktDate, pktDateString } from "./time-range";

export const PURCHASE_LIMITS = {
  lines: 150,
  qty: 100_000,
  unitCost: 1_000_000,
  /** PurchaseRecord.totalCost is a 32-bit integer column. */
  total: 2_000_000_000,
  titleMin: 2,
  titleMax: 120,
  invoiceMax: 60,
  notesMax: 1_000,
  /** How far back a purchase may be dated (typo guard: 2002 instead of 2026). */
  backdateDays: 1_095,
} as const;

const DAY_MS = 86_400_000;
const nf = (n: number) => n.toLocaleString("en-PK");

// ───────────────────────────── Pakistan-time dates ─────────────────────────────

// The two core helpers live in ./time-range (shared with the orders filter); re-exported so callers don't change.
export { parsePktDate, pktDateString };

/** The "YYYY-MM-DD" `days` before today (PKT) — the earliest date the form accepts. */
export function earliestPurchaseDate(now: Date = new Date(), days: number = PURCHASE_LIMITS.backdateDays): string {
  return pktDateString(new Date(now.getTime() - days * DAY_MS));
}

/** What is stored as `purchaseDate`: the exact moment for today, otherwise midday PKT of the chosen day. */
export function purchaseTimestamp(dateStr: string, now: Date = new Date()): Date {
  if (dateStr === pktDateString(now)) return now;
  const start = parsePktDate(dateStr);
  if (!start) throw new Error(`Invalid purchase date: ${dateStr}`);
  return new Date(start.getTime() + 12 * 3_600_000);
}

// ───────────────────────────── Payload schema ─────────────────────────────

const text = (min: number, max: number, label: string) =>
  z
    .string({ error: `${label} is required` })
    .trim()
    .min(min, min <= 1 ? `${label} is required` : `${label} is required (at least ${min} characters)`)
    .max(max, `${label} is too long (max ${nf(max)} characters)`);

const optionalText = (max: number, label: string) =>
  z
    .string()
    .trim()
    .max(max, `${label} is too long (max ${nf(max)} characters)`)
    .nullish()
    .transform((v) => (v ? v : undefined));

export const purchaseLineSchema = z.object({
  variantId: z.string({ error: "Pick a variant" }).min(1, "Pick a variant").max(64, "Pick a variant"),
  qtyAdded: z
    .number({ error: "Quantity: enter a whole number" })
    .int("Quantity: use a whole number of units")
    .min(1, "Quantity must be at least 1")
    .max(PURCHASE_LIMITS.qty, `Quantity can't exceed ${nf(PURCHASE_LIMITS.qty)} units on one line`),
  unitCost: z
    .number({ error: "Unit cost: enter a whole number" })
    .int("Unit cost: use a whole number of rupees")
    .min(0, "Unit cost can't be negative")
    .max(PURCHASE_LIMITS.unitCost, `Unit cost can't exceed Rs. ${nf(PURCHASE_LIMITS.unitCost)}`),
});

export const purchaseInputSchema = z
  .object({
    requestId: z.uuid({ error: "This form is out of date — reload the page and try again" }),
    lotTitle: text(PURCHASE_LIMITS.titleMin, PURCHASE_LIMITS.titleMax, "Lot title"),
    supplierName: text(PURCHASE_LIMITS.titleMin, PURCHASE_LIMITS.titleMax, "Supplier"),
    invoiceNumber: optionalText(PURCHASE_LIMITS.invoiceMax, "Invoice number"),
    purchaseDate: z.string({ error: "Pick the purchase date" }),
    notes: optionalText(PURCHASE_LIMITS.notesMax, "Notes"),
    costing: z.enum(COSTING_METHODS, { error: "Choose how the cost price should be updated" }),
    items: z
      .array(purchaseLineSchema)
      .min(1, "Enter a quantity for at least one variant")
      .max(PURCHASE_LIMITS.lines, `A lot can have at most ${PURCHASE_LIMITS.lines} lines — split it into two purchases`),
  })
  .superRefine((p, ctx) => {
    const add = (path: (string | number)[], message: string) => ctx.addIssue({ code: "custom", path, message });

    // Dates are checked against *today in Pakistan*, evaluated when the payload is validated.
    const now = new Date();
    if (!parsePktDate(p.purchaseDate)) {
      add(["purchaseDate"], "Enter a valid date");
    } else if (p.purchaseDate > pktDateString(now)) {
      add(["purchaseDate"], "The purchase date can't be in the future");
    } else if (p.purchaseDate < earliestPurchaseDate(now)) {
      add(["purchaseDate"], `Purchases can't be dated more than ${Math.round(PURCHASE_LIMITS.backdateDays / 365)} years back`);
    }

    const seen = new Map<string, number>();
    p.items.forEach((it, i) => {
      if (seen.has(it.variantId)) add(["items", i, "variantId"], "This variant is on the lot twice — use one line per variant");
      else seen.set(it.variantId, i);
    });

    const total = p.items.reduce((sum, it) => sum + it.qtyAdded * it.unitCost, 0);
    if (total > PURCHASE_LIMITS.total) add(["items"], `The lot total (Rs. ${nf(total)}) is too large — check the quantities and unit costs`);
  });

/** What the form hands in (before trimming/defaults). */
export type PurchaseFormPayload = z.input<typeof purchaseInputSchema>;
/** What the database layer receives (validated, normalised). */
export type PurchaseInput = z.output<typeof purchaseInputSchema>;

// ───────────────────────────── Ledger filter (URL → validated) ─────────────────────────────

export type LedgerFilter = { q: string; from: string; to: string; page: number };

export const LEDGER_PAGE_SIZE = 20;

const first = (v: string | string[] | undefined): string => (Array.isArray(v) ? (v[0] ?? "") : (v ?? ""));

/** Never trusts the URL: unknown/invalid values are dropped, a reversed date range is put right. */
export function parseLedgerFilter(sp: Record<string, string | string[] | undefined>): LedgerFilter {
  const q = cleanSearchText(first(sp.q), 80);
  let from = first(sp.from);
  let to = first(sp.to);
  if (!parsePktDate(from)) from = "";
  if (!parsePktDate(to)) to = "";
  if (from && to && from > to) [from, to] = [to, from];
  const raw = first(sp.page).trim();
  const n = /^\d{1,5}$/.test(raw) ? Number(raw) : 1;
  const page = n >= 1 && n <= 10_000 ? n : 1;
  return { q, from, to, page };
}
