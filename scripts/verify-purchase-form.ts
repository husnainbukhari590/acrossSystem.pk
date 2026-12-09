// Pure checks for the purchase module: costing maths, Pakistan-time dates, the payload schema, the ledger
// filter parser and the form's state model (no database).
//   npm run verify:purchase-form
import { COSTING_METHODS, costWarning, nextCostPrice } from "../lib/purchase-costing";
import { issuesToFieldErrors } from "../lib/admin/form-errors";
import {
  LEDGER_PAGE_SIZE,
  PURCHASE_LIMITS,
  earliestPurchaseDate,
  parseLedgerFilter,
  parsePktDate,
  pktDateString,
  purchaseInputSchema,
  purchaseTimestamp,
} from "../lib/admin/purchase-schema";
import {
  addProduct,
  applyUnitCost,
  buildPayload,
  emptyForm,
  enteredLines,
  isBlankQty,
  mapErrors,
  previewLine,
  removeProduct,
  setRow,
  totals,
  uuidv4,
  variantLabel,
  wholeNumber,
} from "../lib/admin/purchase-form-model";
import type { PurchaseProduct } from "../lib/admin/purchase-types";

let n = 0;
function check(cond: unknown, name: string, detail?: unknown) {
  if (!cond) {
    console.error("✗", name, detail === undefined ? "" : JSON.stringify(detail));
    process.exit(1);
  }
  n++;
  console.log("✓", name);
}
const eq = (actual: unknown, expected: unknown, name: string) => check(JSON.stringify(actual) === JSON.stringify(expected), name, { actual, expected });

// ───────────────────────────── costing ─────────────────────────────
eq(nextCostPrice("WEIGHTED_AVERAGE", 10, 100, 5, 130), 110, "costing: 10 @100 + 5 @130 → weighted average 110");
eq(nextCostPrice("WEIGHTED_AVERAGE", 0, 999, 8, 400), 400, "costing: empty shelf → the new lot's cost, whatever the old cost said");
eq(nextCostPrice("WEIGHTED_AVERAGE", 3, 100, 1, 101), 100, "costing: 100.25 rounds down");
eq(nextCostPrice("WEIGHTED_AVERAGE", 1, 100, 1, 101), 101, "costing: 100.5 rounds up (to a whole rupee)");
eq(nextCostPrice("WEIGHTED_AVERAGE", 50, 0, 50, 200), 100, "costing: a free-stock history is blended, not ignored");
eq(nextCostPrice("LATEST", 10, 100, 5, 130), 130, "costing: LATEST = this lot's unit cost");
eq(nextCostPrice("LATEST", 0, 100, 1, 0), 0, "costing: LATEST can legitimately be 0");
eq([...COSTING_METHODS], ["WEIGHTED_AVERAGE", "LATEST"], "costing: the two supported methods");
eq(costWarning(0, 500), "Unit cost is Rs. 0 — this pulls the average cost price down.", "warning: zero cost");
check(costWarning(1000, 500)?.includes("more than double") && costWarning(1000, 500)?.includes("Rs. 500"), "warning: double the current cost");
check(costWarning(250, 500)?.includes("less than half"), "warning: half the current cost");
eq(costWarning(999, 500), null, "warning: just under double is fine");
eq(costWarning(251, 500), null, "warning: just over half is fine");
eq(costWarning(700, 0), null, "warning: no current cost → nothing to compare against");

// ───────────────────────────── Pakistan-time dates ─────────────────────────────
eq(pktDateString(new Date("2026-12-10T18:59:59Z")), "2026-12-10", "date: 23:59:59 PKT is still the 10th");
eq(pktDateString(new Date("2026-12-10T19:00:00Z")), "2026-12-11", "date: 00:00 PKT is the next day");
eq(parsePktDate("2026-12-10")?.toISOString(), "2026-12-09T19:00:00.000Z", "date: 'YYYY-MM-DD' → 00:00 PKT as a UTC instant");
for (const bad of ["", "2026-2-3", "2026-02-30", "2026-13-01", "2026-00-10", "abcd-ef-gh", "2026-12-10T00:00", "0050-01-01", " 2026-12-10"]) {
  eq(parsePktDate(bad), null, `date: ${JSON.stringify(bad)} is rejected`);
}
eq(parsePktDate("2028-02-29")?.toISOString(), "2028-02-28T19:00:00.000Z", "date: leap day is accepted");
eq(parsePktDate("2027-02-29"), null, "date: leap day in a non-leap year is rejected");
const NOW = new Date("2026-12-10T08:30:00Z"); // 13:30 PKT
eq(purchaseTimestamp("2026-12-10", NOW).toISOString(), NOW.toISOString(), "date: today is stored as the exact moment");
eq(purchaseTimestamp("2026-12-01", NOW).toISOString(), "2026-12-01T07:00:00.000Z", "date: a past day is stored as midday PKT");
check(pktDateString(purchaseTimestamp("2026-12-01", NOW)) === "2026-12-01", "date: midday PKT stays on that PKT day");
eq(earliestPurchaseDate(NOW), "2023-12-11", "date: earliest accepted date is 1,095 days back");

// ───────────────────────────── payload schema ─────────────────────────────
const today = pktDateString(new Date());
const base = (over: Record<string, unknown> = {}) => ({
  requestId: "6f9619ff-8b86-4d11-b42d-00c04fc964ff",
  lotTitle: "Eid lot 1",
  supplierName: "Faisal Mills",
  invoiceNumber: "",
  purchaseDate: today,
  notes: "",
  costing: "WEIGHTED_AVERAGE",
  items: [{ variantId: "v1", qtyAdded: 10, unitCost: 500 }],
  ...over,
});
const errs = (payload: unknown): Record<string, string> => {
  const r = purchaseInputSchema.safeParse(payload);
  return r.success ? {} : issuesToFieldErrors(r.error);
};
const line = (over: Record<string, unknown> = {}) => ({ variantId: "v1", qtyAdded: 10, unitCost: 500, ...over });

{
  const ok = purchaseInputSchema.safeParse(base());
  check(ok.success, "schema: a normal lot is valid");
  const trimmed = purchaseInputSchema.parse(base({ lotTitle: "  Eid lot 1  ", supplierName: "\tFaisal Mills ", invoiceNumber: "  INV-9 ", notes: "  fine  " }));
  check(trimmed.lotTitle === "Eid lot 1" && trimmed.supplierName === "Faisal Mills" && trimmed.invoiceNumber === "INV-9" && trimmed.notes === "fine", "schema: text fields are trimmed");
  const blank = purchaseInputSchema.parse(base({ invoiceNumber: "   ", notes: null }));
  check(blank.invoiceNumber === undefined && blank.notes === undefined, "schema: blank invoice / notes become 'not given'");

  check("lotTitle" in errs(base({ lotTitle: "" })), "schema: lot title required");
  check("lotTitle" in errs(base({ lotTitle: "  A " })), "schema: lot title needs 2+ characters after trimming");
  check("lotTitle" in errs(base({ lotTitle: "x".repeat(PURCHASE_LIMITS.titleMax + 1) })), "schema: lot title length cap");
  check("supplierName" in errs(base({ supplierName: "" })), "schema: supplier required");
  check("invoiceNumber" in errs(base({ invoiceNumber: "x".repeat(PURCHASE_LIMITS.invoiceMax + 1) })), "schema: invoice number length cap");
  check("notes" in errs(base({ notes: "x".repeat(PURCHASE_LIMITS.notesMax + 1) })), "schema: notes length cap");
  check("requestId" in errs(base({ requestId: "not-a-uuid" })), "schema: request id must be a UUID");
  check("requestId" in errs(base({ requestId: undefined })), "schema: request id required");
  check("costing" in errs(base({ costing: "AVERAGE" })), "schema: unknown costing method rejected");

  // dates
  eq(errs(base({ purchaseDate: "2026-02-30" })).purchaseDate, "Enter a valid date", "schema: impossible date");
  eq(errs(base({ purchaseDate: "" })).purchaseDate, "Enter a valid date", "schema: empty date");
  const tomorrow = pktDateString(new Date(Date.now() + 2 * 86_400_000));
  eq(errs(base({ purchaseDate: tomorrow })).purchaseDate, "The purchase date can't be in the future", "schema: future date rejected");
  eq(errs(base({ purchaseDate: pktDateString(new Date(Date.now() - 86_400_000)) })), {}, "schema: yesterday is fine");
  eq(errs(base({ purchaseDate: earliestPurchaseDate() })), {}, "schema: the earliest allowed day is accepted");
  check(errs(base({ purchaseDate: "2002-06-01" })).purchaseDate?.includes("3 years"), "schema: a typo'd old year is rejected");

  // lines
  check("items" in errs(base({ items: [] })), "schema: at least one line");
  check("items" in errs(base({ items: Array.from({ length: PURCHASE_LIMITS.lines + 1 }, (_, i) => line({ variantId: `v${i}` })) })), "schema: line-count cap");
  eq(errs(base({ items: Array.from({ length: PURCHASE_LIMITS.lines }, (_, i) => line({ variantId: `v${i}` })) })), {}, "schema: exactly the cap is fine");
  check("items.0.qtyAdded" in errs(base({ items: [line({ qtyAdded: 0 })] })), "schema: quantity 0 rejected");
  check("items.0.qtyAdded" in errs(base({ items: [line({ qtyAdded: -2 })] })), "schema: negative quantity rejected");
  check("items.0.qtyAdded" in errs(base({ items: [line({ qtyAdded: 2.5 })] })), "schema: fractional quantity rejected");
  check("items.0.qtyAdded" in errs(base({ items: [line({ qtyAdded: Number.NaN })] })), "schema: NaN quantity rejected");
  check("items.0.qtyAdded" in errs(base({ items: [line({ qtyAdded: PURCHASE_LIMITS.qty + 1 })] })), "schema: quantity cap");
  eq(errs(base({ items: [line({ qtyAdded: PURCHASE_LIMITS.qty })] })), {}, "schema: the quantity cap itself is allowed");
  check("items.0.unitCost" in errs(base({ items: [line({ unitCost: -1 })] })), "schema: negative cost rejected");
  check("items.0.unitCost" in errs(base({ items: [line({ unitCost: 1.5 })] })), "schema: fractional cost rejected");
  check("items.0.unitCost" in errs(base({ items: [line({ unitCost: Number.NaN })] })), "schema: NaN cost rejected");
  check("items.0.unitCost" in errs(base({ items: [line({ unitCost: PURCHASE_LIMITS.unitCost + 1 })] })), "schema: cost cap");
  eq(errs(base({ items: [line({ unitCost: 0 })] })), {}, "schema: a zero cost is legal (samples) — the review step warns instead");
  check("items.0.variantId" in errs(base({ items: [line({ variantId: "" })] })), "schema: variant id required");
  const dup = errs(base({ items: [line(), line({ variantId: "v2" }), line({ qtyAdded: 3 })] }));
  check(Object.keys(dup).join() === "items.2.variantId" && dup["items.2.variantId"]?.includes("twice"), "schema: a variant twice → error on the 2nd line only", dup);
  const huge = errs(base({ items: Array.from({ length: 4 }, (_, i) => line({ variantId: `v${i}`, qtyAdded: PURCHASE_LIMITS.qty, unitCost: PURCHASE_LIMITS.unitCost })) }));
  check(huge.items?.includes("too large"), "schema: a lot total beyond the 32-bit column is refused with a clear message", huge);
  const multi = errs(base({ lotTitle: "", supplierName: "", items: [line({ qtyAdded: 0 })] }));
  check("lotTitle" in multi && "supplierName" in multi && "items.0.qtyAdded" in multi, "schema: several problems are reported together", multi);
  // Zod 4 behaviour we rely on: a type-level failure (NaN) suppresses the cross-field checks until it is fixed.
  const staged = errs(base({ items: [line({ qtyAdded: Number.NaN }), line()] }));
  check("items.0.qtyAdded" in staged && !("items.1.variantId" in staged), "schema: cross-field checks wait until per-field problems are fixed (staged errors)", staged);
}

// ───────────────────────────── ledger filter ─────────────────────────────
eq(parseLedgerFilter({}), { q: "", from: "", to: "", page: 1 }, "filter: empty URL → defaults");
eq(parseLedgerFilter({ q: "  mills  " }).q, "mills", "filter: search text is trimmed");
eq(parseLedgerFilter({ q: "x".repeat(200) }).q.length, 80, "filter: search text is capped at 80 characters");
eq(parseLedgerFilter({ q: ["first", "second"] }).q, "first", "filter: a repeated param uses the first value");
eq(parseLedgerFilter({ from: "2026-02-30", to: "garbage" }), { q: "", from: "", to: "", page: 1 }, "filter: invalid dates are dropped");
eq(parseLedgerFilter({ from: "2026-12-20", to: "2026-12-01" }), { q: "", from: "2026-12-01", to: "2026-12-20", page: 1 }, "filter: a reversed range is put right");
eq(parseLedgerFilter({ page: "3" }).page, 3, "filter: page number parsed");
for (const bad of ["0", "-1", "abc", "1.5", "2x", "", "999999", "10001"]) {
  eq(parseLedgerFilter({ page: bad }).page, 1, `filter: page ${JSON.stringify(bad)} → 1`);
}
eq(parseLedgerFilter({ page: "10000" }).page, 10_000, "filter: the highest accepted page");
eq(LEDGER_PAGE_SIZE, 20, "filter: 20 lots per page");

// ───────────────────────────── form model ─────────────────────────────
const product = (id: string, vs: [string, string, string, number, number][]): PurchaseProduct => ({
  id,
  title: `Tee ${id}`,
  slug: `tee-${id}`,
  category: "MEN",
  isActive: true,
  image: null,
  variants: vs.map(([vid, colour, size, stock, cost]) => ({ id: vid, sku: `SKU-${vid}`, colorName: colour, colorHex: "#1f2a44", size, stockQty: stock, costPrice: cost, lowStockThreshold: 5 })),
});
const P1 = product("p1", [["a", "Navy", "M", 4, 400], ["b", "Navy", "L", 0, 400], ["c", "White", "M", 20, 450]]);
const P2 = product("p2", [["d", "Black", "S", 7, 300]]);

check(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(uuidv4()), "model: uuidv4 produces a v4 UUID");
check(new Set(Array.from({ length: 200 }, uuidv4)).size === 200, "model: uuidv4 values are unique");
check(purchaseInputSchema.safeParse(base({ requestId: uuidv4() })).success, "model: generated ids pass the schema's UUID check");
{
  // plain-HTTP dev hosts have no crypto.randomUUID — the fallback must still make valid ids
  const real = Object.getOwnPropertyDescriptor(globalThis, "crypto");
  const swap = (value: unknown) => Object.defineProperty(globalThis, "crypto", { value, configurable: true, writable: true });
  try {
    swap({ getRandomValues: (b: Uint8Array) => globalThis.crypto && b.fill(171) });
    check(purchaseInputSchema.safeParse(base({ requestId: uuidv4() })).success, "model: uuidv4 fallback (getRandomValues only) yields a valid id");
    swap(undefined);
    check(purchaseInputSchema.safeParse(base({ requestId: uuidv4() })).success, "model: uuidv4 fallback (no crypto at all) yields a valid id");
  } finally {
    if (real) Object.defineProperty(globalThis, "crypto", real);
  }
}

eq([wholeNumber("12"), wholeNumber(" 7 "), wholeNumber("0")], [12, 7, 0], "model: wholeNumber reads plain integers");
check(["", "2.5", "-3", "1e3", "abc", "12abc", "٣", "+4", "1,000", "9".repeat(16)].every((s) => Number.isNaN(wholeNumber(s))), "model: wholeNumber is NaN for everything else");
check(["", " ", "0", "00", " 0 "].every(isBlankQty) && !["1", "01", "x", "0.5", "-0"].some(isBlankQty), "model: blank quantity = empty or only zeros");
eq(variantLabel({ colorName: "Sky Blue", size: "0-6M" }), "Sky Blue / 0-6M", "model: variant label");

let s = emptyForm({ today: "2026-12-10", supplierName: "Faisal Mills", requestId: "6f9619ff-8b86-4d11-b42d-00c04fc964ff" });
check(s.lotTitle === "" && s.supplierName === "Faisal Mills" && s.purchaseDate === "2026-12-10" && s.costing === "WEIGHTED_AVERAGE" && s.blocks.length === 0, "model: empty form defaults");
s = addProduct(s, P1);
eq(Object.fromEntries(Object.entries(s.blocks[0]!.rows).map(([k, r]) => [k, r.unitCost])), { a: "400", b: "400", c: "450" }, "model: a product's rows start at its current cost price");
check(Object.values(s.blocks[0]!.rows).every((r) => r.qty === ""), "model: quantities start blank");
check(addProduct(s, P1) === s, "model: adding the same product twice is a no-op");
s = addProduct(s, P2);
eq(s.blocks.map((b) => b.product.id), ["p1", "p2"], "model: products keep the order they were added in");

eq(enteredLines(s), [], "model: nothing entered yet → no lines");
s = setRow(s, "p1", "a", { qty: "10" });
s = setRow(s, "p1", "b", { qty: "0" }); // zero = not part of the lot
s = setRow(s, "p1", "c", { qty: "  " });
s = setRow(s, "p2", "d", { qty: "5", unitCost: "310" });
eq(enteredLines(s).map((l) => l.variant.id), ["a", "d"], "model: only rows with a quantity are part of the lot (0 and blanks are ignored)");
eq(setRow(s, "nope", "a", { qty: "1" }), s, "model: editing an unknown product changes nothing");
eq(setRow(s, "p1", "zzz", { qty: "1" }), s, "model: editing an unknown variant changes nothing");

eq(previewLine(P1.variants[0]!, s.blocks[0]!.rows.a!, "WEIGHTED_AVERAGE"), { qty: 10, unitCost: 400, lineTotal: 4000, stockAfter: 14, costAfter: 400 }, "preview: same cost → unchanged cost price");
eq(previewLine(P1.variants[0]!, { qty: "10", unitCost: "520" }, "WEIGHTED_AVERAGE"), { qty: 10, unitCost: 520, lineTotal: 5200, stockAfter: 14, costAfter: 486 }, "preview: weighted average (4 @400 + 10 @520 → 486)");
eq(previewLine(P1.variants[0]!, { qty: "10", unitCost: "520" }, "LATEST")?.costAfter, 520, "preview: LATEST takes the new cost");
eq(previewLine(P1.variants[0]!, { qty: "", unitCost: "400" }, "LATEST"), null, "preview: blank quantity → no preview");
eq(previewLine(P1.variants[0]!, { qty: "3", unitCost: "" }, "LATEST"), null, "preview: blank cost → no preview");
eq(previewLine(P1.variants[0]!, { qty: "2.5", unitCost: "400" }, "LATEST"), null, "preview: a fractional quantity → no preview");

eq(totals(s), { lines: 2, units: 15, cost: 10 * 400 + 5 * 310 }, "totals: lines, units and lot cost");
eq(totals(setRow(s, "p2", "d", { unitCost: "oops" })), { lines: 2, units: 15, cost: 4000 }, "totals: a bad cost is left out of the cost total, not NaN");
s = applyUnitCost(s, "p1", "640");
eq(Object.values(s.blocks[0]!.rows).map((r) => r.unitCost), ["640", "640", "640"], "model: 'same unit cost for all' sets every row of that product");
eq(s.blocks[1]!.rows.d!.unitCost, "310", "model: …and leaves other products alone");

const built = buildPayload({ ...s, requestId: "6f9619ff-8b86-4d11-b42d-00c04fc964ff", lotTitle: "Eid lot", supplierName: "Faisal Mills" });
eq(built.variantAt, ["a", "d"], "payload: variantAt follows the items order");
eq(built.payload.items, [{ variantId: "a", qtyAdded: 10, unitCost: 640 }, { variantId: "d", qtyAdded: 5, unitCost: 310 }], "payload: numbers, not strings");
check(purchaseInputSchema.safeParse(built.payload).success, "payload: a normal form state passes the real schema");
const bad = buildPayload(setRow(setRow(s, "p1", "a", { qty: "2.5" }), "p2", "d", { unitCost: "" }));
check(Number.isNaN(bad.payload.items[0]!.qtyAdded) && Number.isNaN(bad.payload.items[1]!.unitCost), "payload: bad input becomes NaN so the schema flags the exact cell");

const mapped = mapErrors({ "items.0.qtyAdded": "Quantity: enter a whole number", "items.1.unitCost": "Unit cost: enter a whole number", "items.1.variantId": "dup", lotTitle: "Lot title is required", items: "Enter a quantity", "items.9.qtyAdded": "out of range" }, ["a", "d"]);
eq(mapped.rows, { a: { qty: "Quantity: enter a whole number" }, d: { unitCost: "Unit cost: enter a whole number", variant: "dup" } }, "errors: row-level messages land on the right variant");
eq(mapped.top, { lotTitle: "Lot title is required", items: "Enter a quantity", "items.9.qtyAdded": "out of range" }, "errors: form-level (and unmappable) messages stay at the top");

s = removeProduct(s, "p1");
eq(s.blocks.map((b) => b.product.id), ["p2"], "model: a product can be taken off the lot");

console.log(`\nAll ${n} checks passed.`);
