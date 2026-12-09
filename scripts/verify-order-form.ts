// Pure checks for the Orders module: lifecycle rules, the update payload schema, the list-filter parser, the update
// form's change/save logic, the shipping-label decisions and the search-text sanitiser (no database).
//   npm run verify:order-form
import { ORDER_STATUSES, PAYMENT_METHODS, PAYMENT_STATUSES, allowedNextStatuses, isOrderStatus, isPaymentMethod, isPaymentStatus, transitionError, type OrderStatusValue } from "../lib/order-flow";
import { ORDER_STATUS_LABEL } from "../lib/constants";
import { cleanSearchText, escapeLike } from "../lib/search-text";
import { issuesToFieldErrors } from "../lib/admin/form-errors";
import { ORDER_LIMITS, ORDER_PAGE_SIZE, orderListHref, orderUpdateSchema, parseOrderFilter } from "../lib/admin/order-schema";
import { baselineFrom, buildUpdate, canSave, isDirty, movesToRto, restockSummary, savedMessage, statusChoices, valuesFrom, type OrderBaseline } from "../lib/admin/order-form-model";
import { LABEL_MAX_LINES, LABEL_SIZE, labelItems, labelPayment, whatsappHref } from "../lib/admin/order-label";
import { parseLedgerFilter } from "../lib/admin/purchase-schema";
import type { OrderLine } from "../lib/admin/order-types";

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

// ───────────────────────────── lifecycle rules ─────────────────────────────
eq([...ORDER_STATUSES], ["PENDING", "CONFIRMED", "PACKED", "DISPATCHED", "DELIVERED", "RTO"], "flow: six statuses, happy path first, RTO last");
eq(allowedNextStatuses("PENDING"), ["CONFIRMED", "PACKED", "DISPATCHED", "DELIVERED", "RTO"], "flow: a new order can go to any later step (steps may be skipped) or RTO");
eq(allowedNextStatuses("PACKED"), ["DISPATCHED", "DELIVERED", "RTO"], "flow: from Packed only forward, or RTO");
eq(allowedNextStatuses("DELIVERED"), ["RTO"], "flow: a delivered order can still come back (a return)");
eq(allowedNextStatuses("RTO"), [], "flow: RTO is final");
eq(transitionError("RTO", "PENDING"), "A returned (RTO) order is final.", "flow: message for leaving RTO");
check(transitionError("PACKED", "CONFIRMED")?.includes("Packed") && transitionError("PACKED", "CONFIRMED")?.includes("Confirmed") && transitionError("PACKED", "CONFIRMED")?.includes("back"), "flow: going backwards names both steps in words, not enum codes", transitionError("PACKED", "CONFIRMED"));
eq(transitionError("PENDING", "PENDING"), null, "flow: staying put is not an error");
eq(transitionError("DELIVERED", "RTO"), null, "flow: Delivered → RTO is allowed");
{
  let consistent = true;
  for (const from of ORDER_STATUSES) for (const to of ORDER_STATUSES) {
    if (allowedNextStatuses(from).includes(to) !== (from !== to && transitionError(from, to) === null)) consistent = false;
  }
  check(consistent, "flow: allowedNextStatuses and transitionError agree for all 36 pairs");
}
check(isOrderStatus("RTO") && !isOrderStatus("rto") && !isOrderStatus("SHIPPED") && !isOrderStatus(null) && !isOrderStatus(3), "guards: order status — exact, case-sensitive");
check(isPaymentStatus("REFUNDED") && !isPaymentStatus("refunded") && isPaymentMethod("COD") && !isPaymentMethod("cod") && PAYMENT_STATUSES.length === 4 && PAYMENT_METHODS.length === 2, "guards: payment status and method");

// ───────────────────────────── search text ─────────────────────────────
eq(cleanSearchText("a\u0000b", 80), "a b", "search text: NUL becomes a space instead of crashing Postgres");
eq(cleanSearchText("  x \t\n  y  ", 80), "x y", "search text: control characters and runs of spaces collapse");
eq(cleanSearchText("\u007f\u0001", 80), "", "search text: only control characters → empty");
eq(cleanSearchText("abcdef", 3), "abc", "search text: capped");
eq(cleanSearchText("😀😀😀", 3), "😀", "search text: a cap in the middle of an emoji drops the orphaned half");
eq(cleanSearchText("😀😀😀", 4), "😀😀", "search text: a cap on an emoji boundary keeps both");
eq(cleanSearchText("Ali Raza", 80), "Ali Raza", "search text: ordinary text untouched");
eq(parseLedgerFilter({ q: "a\u0000b" }).q, "a b", "ledger filter: NUL in the search is cleaned (was a 500)");
eq(escapeLike("50% off"), "50\\% off", "like: % is escaped so it matches a literal percent sign");
eq(escapeLike("a_b"), "a\\_b", "like: _ is escaped (it would match any single character)");
eq(escapeLike("a\\b"), "a\\\\b", "like: the escape character itself is escaped");
eq(escapeLike("%_\\"), "\\%\\_\\\\", "like: all three together");
eq(escapeLike("Linen Shirt"), "Linen Shirt", "like: ordinary text untouched");

// ───────────────────────────── update payload ─────────────────────────────
const parse = (v: unknown) => orderUpdateSchema.safeParse(v);
const errs = (v: unknown) => {
  const r = parse(v);
  return r.success ? {} : issuesToFieldErrors(r.error);
};
const base = { orderId: "o1", expectedStatus: "PENDING" as OrderStatusValue };

check(parse({ ...base, status: "CONFIRMED" }).success, "update: a forward move is valid");
check(parse({ ...base, status: "DISPATCHED" }).success, "update: skipping steps is valid");
check(errs({ ...base, expectedStatus: "PACKED", status: "CONFIRMED" }).status?.includes("back to"), "update: a backwards move is refused, on the status field", errs({ ...base, expectedStatus: "PACKED", status: "CONFIRMED" }));
eq(errs({ ...base, status: "RTO" }), { confirmRestock: "Tick the box to confirm the items go back into stock." }, "update: RTO needs the explicit confirmation");
eq(errs({ ...base, status: "RTO", confirmRestock: false }), { confirmRestock: "Tick the box to confirm the items go back into stock." }, "update: an unticked confirmation is not a confirmation");
check(parse({ ...base, status: "RTO", confirmRestock: true }).success, "update: RTO with the confirmation is valid");
check(parse({ ...base, expectedStatus: "RTO", status: "RTO", courierName: "TCS" }).success, "update: editing courier on an order that is already RTO needs no confirmation");
eq(errs({ ...base, expectedStatus: "RTO", status: "DELIVERED" }), { status: "A returned (RTO) order is final." }, "update: nothing leaves RTO");
eq(errs(base), { form: "Nothing to save — change something first." }, "update: an empty change is refused");
eq(errs({ ...base, status: "PENDING" }), { form: "Nothing to save — change something first." }, "update: 'moving' to the status it is already in is not a change");
{
  const r = parse({ ...base, courierName: "  TCS  ", trackingNumber: "" });
  check(r.success && r.data.courierName === "TCS" && r.data.trackingNumber === null, "update: courier is trimmed; a blank tracking number means 'clear it' (null)", r.success ? r.data : null);
  const r2 = parse({ ...base, courierName: "   " });
  check(r2.success && r2.data.courierName === null, "update: whitespace-only counts as blank");
  const r3 = parse({ ...base, whatsappVerified: false });
  check(r3.success && r3.data.whatsappVerified === false, "update: un-ticking WhatsApp-verified is a change");
  const r4 = parse({ ...base, trackingNumber: "TCS-123 456" });
  check(r4.success && r4.data.trackingNumber === "TCS-123 456" && r4.data.courierName === undefined, "update: left-out fields stay undefined (= unchanged)");
}
eq(errs({ ...base, courierName: "x".repeat(ORDER_LIMITS.courierMax + 1) }), { courierName: `Courier is too long (max ${ORDER_LIMITS.courierMax} characters)` }, "update: courier length limit");
check(parse({ ...base, courierName: "x".repeat(ORDER_LIMITS.courierMax) }).success, "update: courier at the limit is fine");
eq(errs({ ...base, trackingNumber: "x".repeat(ORDER_LIMITS.trackingMax + 1) }), { trackingNumber: `Tracking number is too long (max ${ORDER_LIMITS.trackingMax} characters)` }, "update: tracking length limit");
eq(errs({ ...base, trackingNumber: "TC\u0007S" }), { trackingNumber: "Tracking number contains characters that can't be used" }, "update: control characters are refused");
eq(errs({ ...base, courierName: 123 }), { courierName: "Courier must be text" }, "update: non-text courier");
eq(errs({ ...base, status: "SHIPPED" }), { status: "Unknown order status" }, "update: unknown status");
eq(errs({ ...base, expectedStatus: "NOPE", status: "CONFIRMED" }), { expectedStatus: "Unknown order status" }, "update: unknown expected status");
eq(errs({ ...base, paymentStatus: "OK" }), { paymentStatus: "Unknown payment status" }, "update: unknown payment status");
eq(errs({ ...base, whatsappVerified: "yes" }), { whatsappVerified: "Invalid WhatsApp flag" }, "update: WhatsApp flag must be a boolean");
eq(errs({ orderId: "", expectedStatus: "PENDING", status: "CONFIRMED" }), { orderId: "Missing order" }, "update: an order id is required");
eq(errs({ orderId: "x".repeat(65), expectedStatus: "PENDING", status: "CONFIRMED" }), { orderId: "Missing order" }, "update: an absurd order id is refused");
{
  const r = parse({ ...base, paymentStatus: "PAID", extra: 1 });
  check(r.success && !("extra" in r.data), "update: ...and stripped from the result");
}

// ───────────────────────────── list filter ─────────────────────────────
eq(parseOrderFilter({}), { status: "", method: "", pay: "", q: "", from: "", to: "", page: 1 }, "filter: nothing in the URL → everything, page 1");
eq(
  parseOrderFilter({ status: "RTO", method: "COD", pay: "PAID", q: "  ali  ", from: "2026-01-02", to: "2026-01-05", page: "3" }),
  { status: "RTO", method: "COD", pay: "PAID", q: "ali", from: "2026-01-02", to: "2026-01-05", page: 3 },
  "filter: a full, valid URL",
);
eq(parseOrderFilter({ status: "rto", method: "cod", pay: "OK" }), { status: "", method: "", pay: "", q: "", from: "", to: "", page: 1 }, "filter: unknown or wrong-case values are dropped");
eq(parseOrderFilter({ from: "2026-02-30", to: "garbage" }), { status: "", method: "", pay: "", q: "", from: "", to: "", page: 1 }, "filter: impossible and garbage dates are dropped");
{
  const f = parseOrderFilter({ from: "2026-03-10", to: "2026-03-01" });
  check(f.from === "2026-03-01" && f.to === "2026-03-10", "filter: a reversed range is swapped", f);
}
for (const bad of ["0", "-1", "abc", "1e3", "100000", "1.5", " ", "007x"]) check(parseOrderFilter({ page: bad }).page === 1, `filter: page "${bad}" → 1`);
check(parseOrderFilter({ page: "10000" }).page === 10000 && parseOrderFilter({ page: " 2 " }).page === 2, "filter: page bounds");
eq(parseOrderFilter({ status: ["DELIVERED", "RTO"], q: ["x", "y"] }), { status: "DELIVERED", method: "", pay: "", q: "x", from: "", to: "", page: 1 }, "filter: a repeated param uses its first value");
eq(parseOrderFilter({ q: "a\u0000b" }).q, "a b", "filter: NUL in the search is cleaned");
check(parseOrderFilter({ q: "x".repeat(500) }).q.length === ORDER_LIMITS.searchMax, "filter: search text is capped");
eq(orderListHref({}), "/admin/orders", "href: defaults leave the URL bare");
eq(orderListHref({ status: "PACKED", q: "ali", page: 2 }), "/admin/orders?status=PACKED&q=ali&page=2", "href: only what's set");
eq(orderListHref({ status: "PACKED", q: "ali", page: 4 }, { status: "", page: 1 }), "/admin/orders?q=ali", "href: an override clears a tab and resets to page 1");
eq(orderListHref({ q: "a&b=c d" }), "/admin/orders?q=a%26b%3Dc+d", "href: values are encoded");
check(ORDER_PAGE_SIZE === 25, "filter: 25 orders per page");

// ───────────────────────────── update form model ─────────────────────────────
const order = { orderStatus: "PACKED" as OrderStatusValue, courierName: null, trackingNumber: "TRK-1", paymentStatus: "PENDING" as const, whatsappVerified: true };
const b: OrderBaseline = baselineFrom(order);
eq(b, { status: "PACKED", courierName: "", trackingNumber: "TRK-1", paymentStatus: "PENDING", whatsappVerified: true }, "form: baseline turns nulls into empty text");
eq(statusChoices(b), ["PACKED", "DISPATCHED", "DELIVERED", "RTO"], "form: choices = where it is now, then every move the server accepts");
eq(statusChoices(baselineFrom({ ...order, orderStatus: "RTO" })), ["RTO"], "form: a returned order offers nothing else");
const v0 = valuesFrom(b);
check(!isDirty(b, v0) && !canSave(b, v0), "form: untouched → not dirty, can't save");
check(!isDirty(b, { ...v0, courierName: "   " }), "form: typing only spaces into an empty box is not a change");
check(isDirty(b, { ...v0, courierName: "TCS" }) && canSave(b, { ...v0, courierName: "TCS" }), "form: a courier makes it dirty and saveable");
check(isDirty(b, { ...v0, trackingNumber: "" }), "form: clearing tracking is a change");
check(isDirty(b, { ...v0, paymentStatus: "PAID" }) && isDirty(b, { ...v0, whatsappVerified: false }), "form: payment and WhatsApp edits count");
eq(buildUpdate("o1", b, v0), { orderId: "o1", expectedStatus: "PACKED" }, "payload: no changes → just the id and the status the admin saw");
eq(buildUpdate("o1", b, { ...v0, courierName: "TCS" }), { orderId: "o1", expectedStatus: "PACKED", courierName: "TCS" }, "payload: only the changed field is sent (so a stale form can't clobber the others)");
eq(buildUpdate("o1", b, { ...v0, status: "DISPATCHED", courierName: "TCS", trackingNumber: "TRK-2" }), { orderId: "o1", expectedStatus: "PACKED", status: "DISPATCHED", courierName: "TCS", trackingNumber: "TRK-2" }, "payload: status + courier + tracking together");
eq(buildUpdate("o1", b, { ...v0, trackingNumber: "" }), { orderId: "o1", expectedStatus: "PACKED", trackingNumber: "" }, "payload: a cleared field is sent as blank");
eq(buildUpdate("o1", b, { ...v0, status: "RTO", confirmRestock: true }), { orderId: "o1", expectedStatus: "PACKED", status: "RTO", confirmRestock: true }, "payload: RTO carries the confirmation");
check(movesToRto(b, { ...v0, status: "RTO" }) && !movesToRto(baselineFrom({ ...order, orderStatus: "RTO" }), { ...valuesFrom(baselineFrom({ ...order, orderStatus: "RTO" })) }), "form: only a move INTO RTO is the irreversible one");
check(!canSave(b, { ...v0, status: "RTO", confirmRestock: false }) && canSave(b, { ...v0, status: "RTO", confirmRestock: true }), "form: RTO can't be saved until the box is ticked");
// The form and the server must agree on what can be saved.
{
  const scenarios: [string, ReturnType<typeof valuesFrom>][] = [
    ["untouched", v0],
    ["courier", { ...v0, courierName: "TCS" }],
    ["cleared tracking", { ...v0, trackingNumber: "" }],
    ["forward", { ...v0, status: "DELIVERED" }],
    ["rto unconfirmed", { ...v0, status: "RTO" }],
    ["rto confirmed", { ...v0, status: "RTO", confirmRestock: true }],
    ["payment", { ...v0, paymentStatus: "PAID" }],
    ["whatsapp off", { ...v0, whatsappVerified: false }],
    ["spaces only", { ...v0, courierName: "  " }],
    ["too long", { ...v0, courierName: "x".repeat(ORDER_LIMITS.courierMax + 1) }],
  ];
  for (const [name, v] of scenarios) {
    const server = parse(buildUpdate("o1", b, v)).success;
    const ui = canSave(b, v);
    // Both must give the same answer. The one exception is over-long text: the server refuses it, and in the browser
    // the input's maxLength makes it impossible to type.
    check(name === "too long" ? !server : server === ui, `agreement: UI and server agree on "${name}"`, { server, ui });
  }
}
eq(restockSummary([{ quantity: 2 }, { quantity: 3 }]), { units: 5, lines: 2 }, "form: restock summary counts pieces and lines");
const label = (s: OrderStatusValue) => ORDER_STATUS_LABEL[s] ?? s;
eq(savedMessage("PACKED", { orderStatus: "RTO", restocked: true, restockedUnits: 5 }, label), "Order marked “Returned to origin”. 5 units are back in stock.", "message: RTO restock (plural)");
eq(savedMessage("PACKED", { orderStatus: "RTO", restocked: true, restockedUnits: 1 }, label), "Order marked “Returned to origin”. 1 unit is back in stock.", "message: RTO restock (singular)");
eq(savedMessage("PACKED", { orderStatus: "DISPATCHED", restocked: false, restockedUnits: 0 }, label), "Order moved to “Dispatched”.", "message: a status move");
eq(savedMessage("PACKED", { orderStatus: "PACKED", restocked: false, restockedUnits: 0 }, label), "Changes saved.", "message: other edits");

// ───────────────────────────── shipping label ─────────────────────────────
const pay = (paymentMethod: "COD" | "ONLINE", paymentStatus: "PENDING" | "PAID" | "FAILED" | "REFUNDED") => labelPayment({ paymentMethod, paymentStatus, totalAmount: 3250 });
eq(pay("COD", "PENDING"), { kind: "COLLECT", headline: "CASH ON DELIVERY", amount: 3250, note: "Collect on delivery" }, "label: unpaid COD → the courier collects the full total");
eq(pay("COD", "FAILED").kind, "COLLECT", "label: COD with a failed payment still collects");
eq(pay("COD", "PAID"), { kind: "NOT_PAYABLE", headline: "PAID", amount: null, note: "Do not collect any cash" }, "label: settled COD → collect nothing");
eq(pay("ONLINE", "PAID"), { kind: "PREPAID", headline: "PREPAID", amount: null, note: "Do not collect any cash" }, "label: paid online order → PREPAID");
eq(pay("ONLINE", "PENDING").kind, "UNCONFIRMED", "label: an unpaid online order does NOT say prepaid");
eq(pay("ONLINE", "FAILED").kind, "UNCONFIRMED", "label: a failed online payment doesn't say prepaid either");
check(pay("COD", "REFUNDED").kind === "NOT_PAYABLE" && pay("ONLINE", "REFUNDED").amount === null, "label: refunded → never collect");
check(["COD", "ONLINE"].every((m) => (["PENDING", "FAILED"] as const).every((s) => (pay(m as "COD" | "ONLINE", s).amount === null) === (m === "ONLINE"))), "label: an amount to collect exists only for unsettled COD");
const lines = (k: number): OrderLine[] => Array.from({ length: k }, (_, i) => ({ id: `l${i}`, productTitle: `P${i}`, sku: `S${i}`, colorName: "Navy", size: "M", quantity: i + 1, unitSellingPrice: 100 }));
eq(labelItems(lines(3)), { shown: lines(3), moreLines: 0, moreUnits: 0 }, "label: a short order lists every line");
{
  const r = labelItems(lines(9));
  check(r.shown.length === LABEL_MAX_LINES && r.moreLines === 3 && r.moreUnits === 7 + 8 + 9, "label: a long order is cut at the limit, with a '+ N more' count", r);
}
eq(whatsappHref("03001234567"), "https://wa.me/923001234567", "whatsapp: local format");
eq(whatsappHref("+92 300 1234567"), "https://wa.me/923001234567", "whatsapp: international format");
eq(whatsappHref("0300-1234567"), "https://wa.me/923001234567", "whatsapp: with a dash");
eq(whatsappHref("12345"), null, "whatsapp: not a mobile number → no link");
eq(whatsappHref(""), null, "whatsapp: empty → no link");
check(LABEL_SIZE.width === "100mm" && LABEL_SIZE.height === "150mm", "label: 100 × 150 mm");

console.log(`\nAll ${n} checks passed.`);
