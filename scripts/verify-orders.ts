// Integration test for lib/admin/orders.ts (+ updateOrder in lib/inventory.ts) against a REAL PostgreSQL
// (DATABASE_URL). Everything it creates is tagged and removed afterwards.
//   npm run verify:orders
import type { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { InventoryError, placeOrder, updateOrder } from "../lib/inventory";
import { ORDER_STATUSES, STALE_ORDER_MESSAGE, type OrderStatusValue } from "../lib/order-flow";
import { ORDER_PAGE_SIZE, orderUpdateSchema, parseOrderFilter, type OrderFilter } from "../lib/admin/order-schema";
import { OrderError, applyOrderUpdate, getOrderDetail, listOrders } from "../lib/admin/orders";

const stamp = Date.now().toString(36).toUpperCase();
const tag = `ZO${stamp}`; // the 30 "grid" orders — every filter test is scoped to them with q=tag
const tagX = `ZX${stamp}`; // special-purpose orders that must NOT be part of the grid counts
const slugTag = tag.toLowerCase();

let passed = 0;
function check(cond: unknown, name: string, detail?: unknown) {
  if (!cond) {
    console.error(`✗ ${name}`, detail === undefined ? "" : JSON.stringify(detail));
    process.exitCode = 1;
    throw new Error(`Assertion failed: ${name}`);
  }
  passed++;
  console.log(`✓ ${name}`);
}
const eq = (actual: unknown, expected: unknown, name: string) => check(JSON.stringify(actual) === JSON.stringify(expected), name, { actual, expected });

async function rejects(p: Promise<unknown>, test: (e: unknown) => boolean, name: string) {
  try {
    await p;
  } catch (e) {
    check(test(e), name, e instanceof Error ? e.message : e);
    return;
  }
  check(false, `${name} (it should have been refused)`);
}

const F = (over: Partial<OrderFilter> = {}) => listOrders({ ...parseOrderFilter({}), ...over });
const stockOf = async (id: string) => (await prisma.productVariant.findUniqueOrThrow({ where: { id }, select: { stockQty: true } })).stockQty;
const row = (id: string) => prisma.order.findUniqueOrThrow({ where: { id } });
// What the server action does: validate with the schema, then apply. (async: a schema refusal becomes a rejected promise.)
const upd = async (orderId: string, expectedStatus: OrderStatusValue, rest: Record<string, unknown> = {}) => applyOrderUpdate(orderUpdateSchema.parse({ orderId, expectedStatus, ...rest }));
const isZod = (e: unknown, re: RegExp) => e instanceof Error && e.name === "ZodError" && re.test(e.message);
const customer = { name: `${tagX} Placed`, phone: "03991234567", city: `Lahore ${tag}`, address: "House 1, Test Street 1" };

async function main() {
  // ───────── fixtures ─────────
  const product = await prisma.product.create({
    data: {
      title: `${tag} Gamma`,
      slug: `${slugTag}-gamma`,
      description: "Integration test product — safe to delete.",
      category: "MEN",
      subCategory: "Test Tees",
      sizeGuideType: "MEN_TOPS",
      basePrice: 1000,
      variants: {
        create: [
          { sku: `${tag}-GAM-NAV-M`, colorName: "Navy", colorHex: "#1f2a44", size: "M", costPrice: 400, stockQty: 50 },
          { sku: `${tag}-GAM-WHI-L`, colorName: "White", colorHex: "#f4f4f4", size: "L", costPrice: 450, stockQty: 50 },
        ],
      },
    },
    include: { variants: true },
  });
  const navyM = product.variants.find((v) => v.size === "M")!;
  const whiteL = product.variants.find((v) => v.size === "L")!;

  const now = Date.now();
  const mkOrder = (over: Prisma.OrderUncheckedCreateInput) => prisma.order.create({ data: over });
  const itemOf = (v: typeof navyM, quantity: number) => ({ variantId: v.id, productTitle: product.title, sku: v.sku, colorName: v.colorName, size: v.size, quantity, unitSellingPrice: 1000, unitCostPrice: v.costPrice });

  // 30 grid orders: status cycles through all six (5 each), COD on even, ONLINE on odd, payment status PENDING/PAID/FAILED.
  const GRID = 30;
  for (let i = 0; i < GRID; i++) {
    await mkOrder({
      orderNumber: `${tag}-${String(i).padStart(4, "0")}`,
      name: `${tag} Customer ${i}`,
      phone: `0399${String(1000000 + i)}`,
      email: i === 9 ? `buyer9@${slugTag}.test` : null,
      city: i % 2 === 0 ? `Lahore ${tag}` : `Karachi ${tag}`,
      address: "House 1, Test Street 1",
      paymentMethod: i % 2 === 0 ? "COD" : "ONLINE",
      paymentStatus: (["PENDING", "PAID", "FAILED"] as const)[i % 3]!,
      orderStatus: ORDER_STATUSES[i % 6]!,
      subtotal: 1000 * (i + 1),
      totalAmount: 1000 * (i + 1),
      courierName: i === 3 ? `Courier ${tag}` : null,
      trackingNumber: i === 3 ? `TRK-${tag}-3` : null,
      createdAt: new Date(now - i * 3_600_000),
      items: { create: i === 12 ? [itemOf(navyM, 2), itemOf(whiteL, 3)] : [itemOf(navyM, 1 + (i % 3))] },
    });
  }
  // special-purpose orders (outside the grid): PKT day boundaries and look-alike names for the wildcard test
  const mkX = (name: string, createdAt: Date, i: number) =>
    mkOrder({ orderNumber: `${tagX}-${i}`, name, phone: `0398${String(2000000 + i)}`, city: "Lahore", address: "House 2, Test Street", paymentMethod: "COD", subtotal: 1000, totalAmount: 1000, createdAt, items: { create: [itemOf(navyM, 1)] } });
  await mkX(`${tagX} late`, new Date("2026-03-10T18:30:00Z"), 1); // 23:30 PKT on the 10th
  await mkX(`${tagX} early`, new Date("2026-03-10T19:30:00Z"), 2); // 00:30 PKT on the 11th
  const pct = await mkX(`${tagX} Sale 50% Off`, new Date(now - 90_000_000), 3);
  await mkX(`${tagX} Sale 500 Off`, new Date(now - 91_000_000), 4);

  // ───────── list: basics ─────────
  const all = await F({ q: tag });
  eq([all.total, all.pageCount, all.page, all.rows.length], [GRID, 2, 1, ORDER_PAGE_SIZE], "list: 30 grid orders → 2 pages of 25");
  eq(all.counts, { PENDING: 5, CONFIRMED: 5, PACKED: 5, DISPATCHED: 5, DELIVERED: 5, RTO: 5 }, "list: tab counts per status");
  const times = all.rows.map((r) => r.createdAt);
  check(times.every((t, i) => i === 0 || t <= times[i - 1]!), "list: newest first");
  eq(all.rows[0]!.orderNumber, `${tag}-0000`, "list: the newest order is at the top");
  const page2 = await F({ q: tag, page: 2 });
  eq([page2.rows.length, page2.page], [GRID - ORDER_PAGE_SIZE, 2], "list: page 2 holds the remaining 5");
  check(new Set([...all.rows, ...page2.rows].map((r) => r.id)).size === GRID, "list: no order appears on two pages, none is skipped");
  eq((await F({ q: tag, page: 99 })).page, 2, "list: a page past the end is clamped to the last page");
  eq((await F({ q: `${tag}-0000` })).rows[0]?.units, 1, "list: units = pieces on the order");
  eq((await F({ q: `${tag}-0012` })).rows[0]?.units, 5, "list: units add up across lines (2 + 3)");
  const first = all.rows[0]!;
  check(typeof first.createdAt === "string" && !Number.isNaN(Date.parse(first.createdAt)) && first.phone === "03991000000" && first.paymentMethod === "COD" && first.totalAmount === 1000, "list: row carries the display fields (ISO date, phone, method, total)", first);

  // ───────── list: filters ─────────
  const byStatus = await F({ q: tag, status: "DELIVERED" });
  check(byStatus.total === 5 && byStatus.rows.every((r) => r.orderStatus === "DELIVERED"), "filter: status tab");
  eq(byStatus.counts, all.counts, "filter: tab counts ignore the status tab itself (so every tab shows what it would list)");
  const cod = await F({ q: tag, method: "COD" });
  eq([cod.total, cod.counts.PENDING, cod.counts.PACKED, cod.counts.DELIVERED, cod.counts.CONFIRMED], [15, 5, 5, 5, 0], "filter: payment method narrows the tab counts too");
  eq((await F({ q: tag, status: "DELIVERED", method: "ONLINE" })).total, 0, "filter: status + method combine (every delivered grid order is COD)");
  const paid = await F({ q: tag, pay: "PAID" });
  check(paid.total === 10 && paid.rows.every((r) => r.paymentStatus === "PAID"), "filter: payment status");
  eq((await F({ q: tag, method: "COD", pay: "PAID" })).total, 5, "filter: method + payment status combine");
  // (in the grid, status decides method and payment: every RTO order is ONLINE + FAILED)
  eq((await F({ q: tag, status: "RTO", method: "ONLINE", pay: "FAILED" })).total, 5, "filter: three filters at once");
  eq((await F({ q: tag, status: "RTO", method: "ONLINE", pay: "PAID" })).total, 0, "filter: a three-way combination with nothing in it is simply empty");

  // ───────── list: search ─────────
  eq((await F({ q: `${tag}-0007` })).rows.map((r) => r.orderNumber), [`${tag}-0007`], "search: by order number");
  eq((await F({ q: `${slugTag}-0007` })).total, 1, "search: order number is case-insensitive");
  eq((await F({ q: `${slugTag} customer 27` })).rows.map((r) => r.name), [`${tag} Customer 27`], "search: by customer name, any case");
  eq((await F({ q: `lahore ${tag}` })).total, 15, "search: by city");
  eq((await F({ q: `buyer9@${slugTag}` })).rows.map((r) => r.orderNumber), [`${tag}-0009`], "search: by email");
  eq((await F({ q: `trk-${slugTag}` })).rows.map((r) => r.orderNumber), [`${tag}-0003`], "search: by tracking number");
  eq((await F({ q: `courier ${slugTag}` })).rows.map((r) => r.orderNumber), [`${tag}-0003`], "search: by courier");
  eq((await F({ q: "0399 1000007" })).rows.map((r) => r.orderNumber), [`${tag}-0007`], "search: phone typed with a space");
  eq((await F({ q: "+92 399 1000007" })).rows.map((r) => r.orderNumber), [`${tag}-0007`], "search: phone in international form");
  eq((await F({ q: "03991000007" })).total, 1, "search: full local number");
  eq((await F({ q: "399100000" })).total, 10, "search: a run of digits matches inside the phone (0399100000x → 10 orders)");
  eq((await F({ q: "92399100000" })).total, 10, "search: a partial number in international form still matches");
  eq((await F({ q: "50% Off" })).rows.map((r) => r.name), [`${tagX} Sale 50% Off`], "search: % is a literal, not a wildcard (the look-alike '500 Off' is not matched)");
  eq((await F({ q: "zzz-no-such-order" })).total, 0, "search: no match → empty, no error");
  eq((await F({ q: "' OR 1=1 --" })).total, 0, "search: SQL-looking text is just text");
  eq((await listOrders(parseOrderFilter({ q: "a\u0000b" }))).total, 0, "search: a NUL character is cleaned instead of crashing (was a 500 elsewhere)");
  eq((await F({ q: `${tag} customer`, status: "RTO", method: "ONLINE" })).total, 5, "search: combines with the other filters");

  // ───────── list: Pakistan-day boundaries (UTC+5) ─────────
  eq((await F({ q: tagX, to: "2026-03-10" })).rows.map((r) => r.name), [`${tagX} late`], "dates: 23:30 PKT belongs to the 10th");
  eq((await F({ q: tagX, from: "2026-03-11", to: "2026-03-11" })).rows.map((r) => r.name), [`${tagX} early`], "dates: 00:30 PKT belongs to the 11th");
  eq((await F({ q: tagX, from: "2026-03-10", to: "2026-03-10" })).rows.map((r) => r.name), [`${tagX} late`], "dates: a one-day range is that whole PKT day, both ends inclusive");
  eq((await F({ q: tagX, from: "2026-03-10", to: "2026-03-11" })).rows.map((r) => r.name), [`${tagX} early`, `${tagX} late`], "dates: a two-day range keeps both, newest first");
  eq((await F({ q: tagX, from: "2026-03-12", to: "2026-03-20" })).total, 0, "dates: a range with nothing in it");
  eq((await listOrders(parseOrderFilter({ q: tagX, from: "2026-03-11", to: "2026-03-10" }))).total, 2, "dates: a reversed range from the URL is swapped, not emptied");

  // ───────── detail ─────────
  const detail = (await getOrderDetail(`${tag}-0012`))!;
  eq(detail.items.map((i) => `${i.colorName}/${i.size}/${i.quantity}`), ["Navy/M/2", "White/L/3"], "detail: lines sorted by product, colour, size");
  check(detail.orderStatus === "PENDING" && detail.name === `${tag} Customer 12` && detail.address === "House 1, Test Street 1" && detail.paymentMethod === "COD" && detail.subtotal === 13000 && typeof detail.updatedAt === "string", "detail: carries every field the page shows", detail);
  eq(await getOrderDetail("AS-NOPE00-0000"), null, "detail: an unknown order number → null");
  eq(await getOrderDetail("' OR 1=1 --"), null, "detail: SQL-looking input → null");

  // ───────── updates: forward moves, courier, tracking, WhatsApp ─────────
  const a = await placeOrder({ customer, paymentMethod: "COD", items: [{ variantId: navyM.id, quantity: 2 }, { variantId: whiteL.id, quantity: 1 }] });
  eq([await stockOf(navyM.id), await stockOf(whiteL.id)], [48, 49], "setup: placing an order took 3 pieces off the shelf");
  const s1 = await upd(a.id, "PENDING", { status: "CONFIRMED", whatsappVerified: true });
  check(s1.orderStatus === "CONFIRMED" && s1.whatsappVerified === true && !s1.restocked && s1.restockedUnits === 0, "update: confirm + tick WhatsApp-verified in one save", s1);
  eq((await row(a.id)).whatsappVerified, true, "update: …and it is stored");
  const s2 = await upd(a.id, "CONFIRMED", { status: "DISPATCHED", courierName: "  Leopards  ", trackingNumber: "LP-123" });
  check(s2.orderStatus === "DISPATCHED" && s2.courierName === "Leopards" && s2.trackingNumber === "LP-123", "update: dispatch with courier (trimmed) and tracking number in one save", s2);
  const r2 = await row(a.id);
  check(r2.courierName === "Leopards" && r2.trackingNumber === "LP-123" && r2.orderStatus === "DISPATCHED" && r2.whatsappVerified, "update: stored, and the earlier WhatsApp flag untouched");
  const s3 = await upd(a.id, "DISPATCHED", { trackingNumber: "LP-999" });
  check(s3.trackingNumber === "LP-999" && s3.courierName === "Leopards" && s3.orderStatus === "DISPATCHED", "update: correcting only the tracking number leaves the rest alone");
  const s4 = await upd(a.id, "DISPATCHED", { courierName: "", trackingNumber: "" });
  check(s4.courierName === null && s4.trackingNumber === null, "update: blank clears courier and tracking (null)", s4);
  eq([(await row(a.id)).courierName, (await row(a.id)).trackingNumber], [null, null], "update: …stored as NULL");
  const s5 = await upd(a.id, "DISPATCHED", { paymentStatus: "PAID" });
  eq(s5.paymentStatus, "PAID", "update: payment status can be set on its own (e.g. an online payment confirmed)");
  const s6 = await upd(a.id, "DISPATCHED", { whatsappVerified: false });
  eq(s6.whatsappVerified, false, "update: WhatsApp flag can be cleared");

  // ───────── updates: refusals and stale forms ─────────
  await rejects(upd(a.id, "DISPATCHED", { status: "PACKED" }), (e) => isZod(e, /back/), "refused: moving backwards is caught by the schema, before it reaches the database");
  await rejects(applyOrderUpdate({ orderId: a.id, expectedStatus: "DISPATCHED", status: "CONFIRMED" } as never), (e) => e instanceof OrderError && /Cannot move an order from “Dispatched” back to “Confirmed”/.test(e.message), "refused: moving backwards, even if the payload skipped the schema — in words, not enum codes");
  await rejects(upd("no-such-order-id", "PENDING", { status: "CONFIRMED" }), (e) => e instanceof OrderError && e.message === "This order no longer exists.", "refused: an unknown order");
  // stale: the admin's page still says PENDING, but the order has moved on
  const b = await placeOrder({ customer, paymentMethod: "COD", items: [{ variantId: navyM.id, quantity: 1 }] });
  await upd(b.id, "PENDING", { status: "CONFIRMED" });
  await rejects(upd(b.id, "PENDING", { status: "PACKED" }), (e) => e instanceof OrderError && e.message === STALE_ORDER_MESSAGE, "stale: a status change from an out-of-date page is refused");
  eq((await row(b.id)).orderStatus, "CONFIRMED", "stale: …and nothing was changed");
  const s7 = await upd(b.id, "PENDING", { trackingNumber: "T-1" });
  check(s7.orderStatus === "CONFIRMED" && s7.trackingNumber === "T-1", "stale: but an edit that doesn't touch the status still goes through");
  const s8 = await upd(b.id, "PENDING", { status: "CONFIRMED", courierName: "TCS" });
  check(s8.orderStatus === "CONFIRMED" && s8.courierName === "TCS" && !s8.restocked, "stale: repeating a move the order already made is a harmless no-op (plus the other fields)");
  // …and the dangerous one: a stale RTO must NOT restock an order that has since shipped
  const dispatched = await placeOrder({ customer, paymentMethod: "COD", items: [{ variantId: navyM.id, quantity: 4 }] });
  const stockBeforeStaleRto = await stockOf(navyM.id);
  await upd(dispatched.id, "PENDING", { status: "DISPATCHED" });
  await rejects(upd(dispatched.id, "PENDING", { status: "RTO", confirmRestock: true }), (e) => e instanceof OrderError && e.message === STALE_ORDER_MESSAGE, "stale RTO: refused when the order has shipped since the admin looked");
  eq(await stockOf(navyM.id), stockBeforeStaleRto, "stale RTO: …and no stock came back");

  // ───────── updates: RTO restocks exactly once ─────────
  const c = await placeOrder({ customer, paymentMethod: "COD", items: [{ variantId: navyM.id, quantity: 2 }, { variantId: whiteL.id, quantity: 1 }] });
  const stockBeforeC = [await stockOf(navyM.id), await stockOf(whiteL.id)];
  const rto = await upd(c.id, "PENDING", { status: "RTO", confirmRestock: true });
  check(rto.orderStatus === "RTO" && rto.restocked && rto.restockedUnits === 3, "RTO: marks the order and reports the 3 pieces returned", rto);
  eq([await stockOf(navyM.id), await stockOf(whiteL.id)], [stockBeforeC[0]! + 2, stockBeforeC[1]! + 1], "RTO: every piece is back on the shelf (2 + 1)");
  const again = await upd(c.id, "PENDING", { status: "RTO", confirmRestock: true });
  check(again.orderStatus === "RTO" && !again.restocked && again.restockedUnits === 0, "RTO: submitting it again is a no-op that says nothing was restocked", again);
  eq([await stockOf(navyM.id), await stockOf(whiteL.id)], [stockBeforeC[0]! + 2, stockBeforeC[1]! + 1], "RTO: …and the stock did not move");
  await rejects(upd(c.id, "RTO", { status: "DELIVERED" }), (e) => isZod(e, /final/), "RTO: final — the schema refuses to leave it");
  await rejects(applyOrderUpdate({ orderId: c.id, expectedStatus: "RTO", status: "DELIVERED" } as never), (e) => e instanceof OrderError && /final/.test(e.message), "RTO: final — and so does the engine, if the schema were skipped");
  eq((await row(c.id)).orderStatus, "RTO", "RTO: …it is still RTO");
  const afterRto = await upd(c.id, "RTO", { courierName: "TCS", trackingNumber: "RET-1", paymentStatus: "REFUNDED" });
  check(afterRto.courierName === "TCS" && afterRto.trackingNumber === "RET-1" && afterRto.paymentStatus === "REFUNDED" && afterRto.orderStatus === "RTO", "RTO: courier, tracking and payment status can still be corrected", afterRto);

  const race = await placeOrder({ customer, paymentMethod: "COD", items: [{ variantId: navyM.id, quantity: 5 }] });
  const stockBeforeRace = await stockOf(navyM.id);
  const results = await Promise.allSettled(Array.from({ length: 6 }, () => upd(race.id, "PENDING", { status: "RTO", confirmRestock: true })));
  const won = results.filter((r): r is PromiseFulfilledResult<Awaited<ReturnType<typeof upd>>> => r.status === "fulfilled" && r.value.restocked);
  const lost = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
  eq(won.length, 1, "RTO race: of 6 simultaneous clicks exactly one restocked");
  check(lost.every((r) => r.reason instanceof OrderError && r.reason.message === STALE_ORDER_MESSAGE), "RTO race: any that lost were told the order had changed, nothing else", lost.map((r) => String(r.reason)));
  eq(await stockOf(navyM.id), stockBeforeRace + 5, "RTO race: stock rose by 5 once — not 30");
  eq((await row(race.id)).orderStatus, "RTO", "RTO race: the order ends in RTO");

  // a delivered order that comes back (customer return)
  const d = await placeOrder({ customer, paymentMethod: "COD", items: [{ variantId: whiteL.id, quantity: 2 }] });
  await upd(d.id, "PENDING", { status: "DELIVERED" });
  const stockDelivered = await stockOf(whiteL.id);
  const back = await upd(d.id, "DELIVERED", { status: "RTO", confirmRestock: true });
  check(back.restocked && back.restockedUnits === 2, "return: a delivered order can go to RTO and its pieces come back", back);
  eq(await stockOf(whiteL.id), stockDelivered + 2, "return: stock rose by 2");

  // ───────── updates: payment rules ─────────
  const codDelivered = await upd((await placeOrder({ customer, paymentMethod: "COD", items: [{ variantId: navyM.id, quantity: 1 }] })).id, "PENDING", { status: "DELIVERED" });
  eq(codDelivered.paymentStatus, "PAID", "payment: delivering a COD order marks it Paid (cash taken at the door)");
  const onlineDelivered = await upd((await placeOrder({ customer, paymentMethod: "ONLINE", items: [{ variantId: navyM.id, quantity: 1 }] })).id, "PENDING", { status: "DELIVERED" });
  eq(onlineDelivered.paymentStatus, "PENDING", "payment: delivering an ONLINE order does NOT mark it Paid by itself");
  const explicit = await upd((await placeOrder({ customer, paymentMethod: "COD", items: [{ variantId: navyM.id, quantity: 1 }] })).id, "PENDING", { status: "DELIVERED", paymentStatus: "FAILED" });
  eq(explicit.paymentStatus, "FAILED", "payment: a payment status chosen in the same save beats the COD auto-paid rule");
  const onlinePaid = await upd((await placeOrder({ customer, paymentMethod: "ONLINE", items: [{ variantId: navyM.id, quantity: 1 }] })).id, "PENDING", { status: "CONFIRMED", paymentStatus: "PAID" });
  check(onlinePaid.orderStatus === "CONFIRMED" && onlinePaid.paymentStatus === "PAID", "payment: confirm an online order and mark it Paid in one save");
  const sameValue = await placeOrder({ customer, paymentMethod: "COD", items: [{ variantId: navyM.id, quantity: 1 }] });
  eq((await upd(sameValue.id, "PENDING", { status: "DELIVERED", paymentStatus: "PENDING" })).paymentStatus, "PAID", "payment: sending the unchanged value is not an override — COD delivered still becomes Paid");

  // ───────── updates: engine details ─────────
  const e0 = await placeOrder({ customer, paymentMethod: "COD", items: [{ variantId: navyM.id, quantity: 1 }] });
  const quiet = await updateOrder(e0.id, {});
  check(!quiet.restocked && quiet.order.updatedAt.getTime() === e0.updatedAt.getTime(), "engine: an empty patch writes nothing (updatedAt unchanged)");
  const nulls = await updateOrder(e0.id, { courierName: "TCS", trackingNumber: "X1" });
  const keep = await updateOrder(e0.id, { whatsappVerified: true });
  check(keep.order.courierName === "TCS" && keep.order.trackingNumber === "X1" && keep.order.whatsappVerified, "engine: undefined fields are left alone, only the given ones change", [nulls.order.courierName, keep.order]);
  await rejects(updateOrder(e0.id, { status: "PACKED" }, { expectedStatus: "CONFIRMED" }), (e) => e instanceof InventoryError && e.code === "CONFLICT", "engine: expectedStatus mismatch → CONFLICT");
  const noGuard = await updateOrder(e0.id, { status: "PACKED" });
  eq(noGuard.order.orderStatus, "PACKED", "engine: without expectedStatus the move simply follows the rules");
  await rejects(updateOrder("nope", { status: "CONFIRMED" }), (e) => e instanceof InventoryError && e.code === "ORDER_NOT_FOUND", "engine: unknown order → ORDER_NOT_FOUND");

  // the table sees the updates
  const afterAll = await F({ q: customer.name });
  check(afterAll.total >= 8 && afterAll.counts.RTO >= 3 && afterAll.counts.DELIVERED >= 4, "list: the orders just changed show under their new statuses", afterAll.counts);
  eq((await getOrderDetail(c.orderNumber))?.paymentStatus, "REFUNDED", "detail: shows the corrected payment status");
  check(pct.name.includes("50%"), "fixture sanity: the wildcard look-alike exists");
}

main()
  .then(() => console.log(`\nAll ${passed} checks passed.\n(fixtures cleaned up)`))
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    // order matters: orders (and their lines) → product (OrderItem → variant is RESTRICT)
    await prisma.order.deleteMany({ where: { OR: [{ name: { startsWith: tag } }, { name: { startsWith: tagX } }, { items: { some: { sku: { startsWith: tag } } } }] } });
    await prisma.product.deleteMany({ where: { slug: { startsWith: slugTag } } });
    await prisma.$disconnect();
  });
