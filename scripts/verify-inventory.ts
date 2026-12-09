// Integration test for lib/inventory.ts against a REAL PostgreSQL (DATABASE_URL).
// Creates an isolated fixture product, exercises every transaction path including
// concurrency, then removes everything it created.   Run: npm run verify:inventory
import { prisma } from "../lib/prisma";
import { InventoryError, placeOrder, quoteOrder, recordPurchase, updateOrderStatus } from "../lib/inventory";

let passed = 0;
function check(cond: unknown, name: string, detail?: unknown) {
  if (!cond) {
    console.error(`✗ ${name}`, detail ?? "");
    process.exitCode = 1;
    throw new Error(`Assertion failed: ${name}`);
  }
  passed++;
  console.log(`✓ ${name}`);
}
async function expectCode(p: Promise<unknown>, code: string, name: string) {
  try {
    await p;
  } catch (e) {
    check(e instanceof InventoryError && e.code === code, name, e);
    return;
  }
  check(false, `${name} (expected ${code}, but it succeeded)`);
}

const customer = { name: "Test Buyer", phone: "03001234567", city: "Lahore", address: "House 1, Street 2" };
const stockOf = async (id: string) => (await prisma.productVariant.findUniqueOrThrow({ where: { id } })).stockQty;

async function main() {
  const tag = `vt${Date.now()}`;
  const product = await prisma.product.create({
    data: {
      title: "Verify Tee", slug: tag, description: "fixture", category: "MEN", subCategory: "T-Shirts",
      sizeGuideType: "MEN_TOPS", basePrice: 1500, salePrice: 1200,
      variants: {
        create: [
          { sku: `${tag}-A`, colorName: "Black", colorHex: "#000000", size: "M", costPrice: 600, stockQty: 3 },
          { sku: `${tag}-B`, colorName: "Black", colorHex: "#000000", size: "L", costPrice: 600, stockQty: 10, priceOverride: 900 },
          { sku: `${tag}-C`, colorName: "Black", colorHex: "#000000", size: "XL", costPrice: 600, stockQty: 10 },
          { sku: `${tag}-D`, colorName: "Black", colorHex: "#000000", size: "S", costPrice: 600, stockQty: 1 },
        ],
      },
    },
    include: { variants: true },
  });
  const [A, B, C, D] = ["M", "L", "XL", "S"].map((s) => product.variants.find((v) => v.size === s)!);
  const rule = await prisma.bundleRule.create({
    data: { name: `${tag} bundle`, category: "MEN", minQty: 3, bundlePrice: 2700 },
  });
  const limited = await prisma.coupon.create({
    data: { code: tag.toUpperCase(), discountType: "FIXED", value: 100, usageLimit: 2 },
  });

  try {
    // 1 ── pricing from DB truth, snapshots, stock decrement
    const o1 = await placeOrder({
      customer, paymentMethod: "COD",
      items: [{ variantId: B!.id, quantity: 1 }, { variantId: C!.id, quantity: 1 }],
    });
    const byVariant = Object.fromEntries(o1.items.map((i) => [i.variantId, i]));
    check(byVariant[B!.id]!.unitSellingPrice === 900, "variant priceOverride wins");
    check(byVariant[C!.id]!.unitSellingPrice === 1200, "product salePrice used when no override");
    check(byVariant[C!.id]!.unitCostPrice === 600, "cost snapshot stored on the order item");
    check(o1.subtotal === 2100 && o1.shippingFee === 250 && o1.totalAmount === 2350, "totals + shipping", o1);
    check((await stockOf(B!.id)) === 9 && (await stockOf(C!.id)) === 9, "stock decremented");

    // 2 ── bundle discount applied server-side (3 units → Rs. 2,700)
    const o2 = await placeOrder({ customer, paymentMethod: "ONLINE", items: [{ variantId: C!.id, quantity: 3 }] });
    check(o2.subtotal === 3600 && o2.discountAmount === 900 && o2.totalAmount === 2700 + 250, "bundle discount", o2);

    // 3 ── all-or-nothing rollback
    const before = await stockOf(B!.id);
    await expectCode(
      placeOrder({ customer, paymentMethod: "COD", items: [{ variantId: B!.id, quantity: 2 }, { variantId: D!.id, quantity: 5 }] }),
      "OUT_OF_STOCK", "oversell rejected",
    );
    check((await stockOf(B!.id)) === before, "earlier decrement rolled back on failure");
    check((await stockOf(D!.id)) === 1, "short variant untouched");

    // 4 ── concurrency: 10 buyers race for 3 units
    const race = await Promise.allSettled(
      Array.from({ length: 10 }, () => placeOrder({ customer, paymentMethod: "COD", items: [{ variantId: A!.id, quantity: 1 }] })),
    );
    const ok = race.filter((r) => r.status === "fulfilled").length;
    check(ok === 3, "exactly 3 of 10 concurrent buyers succeed", ok);
    check((await stockOf(A!.id)) === 0, "stock hits exactly zero, never negative");

    // 5 ── invalid input
    await expectCode(placeOrder({ customer, paymentMethod: "COD", items: [] }), "EMPTY_ORDER", "empty order rejected");
    await expectCode(placeOrder({ customer, paymentMethod: "COD", items: [{ variantId: B!.id, quantity: 0 }] }), "INVALID_QUANTITY", "zero qty rejected");
    await expectCode(placeOrder({ customer, paymentMethod: "COD", items: [{ variantId: "nope", quantity: 1 }] }), "VARIANT_NOT_FOUND", "unknown variant rejected");

    // 6 ── coupon usage limit is atomic
    const couponRace = await Promise.allSettled(
      Array.from({ length: 5 }, () =>
        placeOrder({ customer, paymentMethod: "COD", couponCode: limited.code.toLowerCase(), items: [{ variantId: C!.id, quantity: 1 }] }),
      ),
    );
    check(couponRace.filter((r) => r.status === "fulfilled").length === 2, "coupon usageLimit=2 honoured under concurrency");
    check((await prisma.coupon.findUniqueOrThrow({ where: { id: limited.id } })).usedCount === 2, "coupon usedCount == 2");
    await expectCode(placeOrder({ customer, paymentMethod: "COD", couponCode: "NOPE", items: [{ variantId: C!.id, quantity: 1 }] }), "COUPON_INVALID", "unknown coupon rejected");

    // 7 ── purchases: stock + weighted-average cost, duplicate lines, totalCost
    const stockBefore = await stockOf(D!.id); // 1 @ cost 600
    const pr = await recordPurchase({
      lotTitle: "Lot 1", supplierName: "Mill A",
      items: [{ variantId: D!.id, qtyAdded: 3, unitCost: 1000 }, { variantId: D!.id, qtyAdded: 1, unitCost: 800 }],
    });
    const d = await prisma.productVariant.findUniqueOrThrow({ where: { id: D!.id } });
    check(d.stockQty === stockBefore + 4, "purchase increments stock (duplicate lines merged)");
    // (1×600 + 3×1000)/4 = 900 ; (4×900 + 1×800)/5 = 880
    check(d.costPrice === 880, "weighted-average cost across duplicate lines", d.costPrice);
    check(pr.totalCost === 3 * 1000 + 800, "totalCost computed server-side");
    await recordPurchase({ lotTitle: "Lot 2", supplierName: "Mill A", costing: "LATEST", items: [{ variantId: D!.id, qtyAdded: 1, unitCost: 700 }] });
    check((await prisma.productVariant.findUniqueOrThrow({ where: { id: D!.id } })).costPrice === 700, "LATEST costing overrides");
    await expectCode(recordPurchase({ lotTitle: "x", supplierName: "x", items: [{ variantId: "nope", qtyAdded: 1, unitCost: 1 }] }), "VARIANT_NOT_FOUND", "purchase of unknown variant rejected");

    // 8 ── order lifecycle + RTO restock exactly once
    const o3 = await placeOrder({ customer, paymentMethod: "COD", items: [{ variantId: B!.id, quantity: 2 }] });
    const afterSale = await stockOf(B!.id);
    await updateOrderStatus(o3.id, "CONFIRMED");
    await updateOrderStatus(o3.id, "DISPATCHED", { courierName: "TCS", trackingNumber: "TCS123" });
    await expectCode(updateOrderStatus(o3.id, "PACKED"), "INVALID_TRANSITION", "cannot move backwards");
    const rtos = await Promise.allSettled([updateOrderStatus(o3.id, "RTO"), updateOrderStatus(o3.id, "RTO"), updateOrderStatus(o3.id, "RTO")]);
    check(rtos.some((r) => r.status === "fulfilled"), "an RTO request succeeds");
    check((await stockOf(B!.id)) === afterSale + 2, "RTO restocks exactly once under concurrent clicks");
    await updateOrderStatus(o3.id, "RTO"); // idempotent re-submit
    check((await stockOf(B!.id)) === afterSale + 2, "repeat RTO does not restock again");
    await expectCode(updateOrderStatus(o3.id, "DELIVERED"), "INVALID_TRANSITION", "RTO is terminal");
    const o3row = await prisma.order.findUniqueOrThrow({ where: { id: o3.id } });
    check(o3row.courierName === "TCS" && o3row.trackingNumber === "TCS123", "courier details persisted");

    const o4 = await placeOrder({ customer, paymentMethod: "COD", items: [{ variantId: C!.id, quantity: 1 }] });
    await updateOrderStatus(o4.id, "DELIVERED");
    check((await prisma.order.findUniqueOrThrow({ where: { id: o4.id } })).paymentStatus === "PAID", "delivered COD order becomes PAID");
    await expectCode(updateOrderStatus("missing", "CONFIRMED"), "ORDER_NOT_FOUND", "unknown order rejected");

    // 8b ── quoteOrder: authoritative, read-only, and consistent with placeOrder
    const stockBeforeQuote = await stockOf(C!.id);
    const q = await quoteOrder({ items: [{ variantId: C!.id, quantity: 3 }] });
    check(q.totals.totalAmount === o2.totalAmount && q.totals.discountAmount === o2.discountAmount, "quote total/discount equals what placeOrder charged", q.totals);
    check(q.issues.length === 0 && q.lines[0]?.unitPrice === 1200, "quote: no issues, DB unit price");
    check((await stockOf(C!.id)) === stockBeforeQuote, "quote never changes stock");
    const qShort = await quoteOrder({ items: [{ variantId: D!.id, quantity: 40 }] });
    check(qShort.issues.length === 1 && /Only \d+ left/.test(qShort.issues[0]!.message), "quote flags a stock shortage instead of throwing", qShort.issues);
    const qGone = await quoteOrder({ items: [{ variantId: "nope", quantity: 1 }] });
    check(qGone.issues.length === 1 && qGone.lines.length === 0, "quote flags an unknown variant");
    const qBad = await quoteOrder({ items: [{ variantId: C!.id, quantity: 1 }], couponCode: "NOPE" });
    check(qBad.coupon === null && qBad.couponError !== null, "quote reports a bad coupon without throwing", qBad.couponError);
    const qUsed = await quoteOrder({ items: [{ variantId: C!.id, quantity: 1 }], couponCode: limited.code });
    check(qUsed.coupon === null && /redeemed/.test(qUsed.couponError ?? ""), "quote reports an exhausted coupon", qUsed.couponError);
    await expectCode(quoteOrder({ items: [{ variantId: C!.id, quantity: -1 }] }), "INVALID_QUANTITY", "quote rejects invalid quantity");

    // 9 ── DB-level guard
    let blocked = false;
    try {
      await prisma.$executeRaw`UPDATE "ProductVariant" SET "stockQty" = -1 WHERE id = ${A!.id}`;
    } catch { blocked = true; }
    check(blocked, "CHECK constraint blocks negative stock at the database level");

    console.log(`\nAll ${passed} checks passed.`);
  } finally {
    await prisma.order.deleteMany({ where: { items: { some: { sku: { startsWith: tag } } } } });
    await prisma.purchaseRecord.deleteMany({ where: { items: { some: { variant: { productId: product.id } } } } });
    await prisma.product.delete({ where: { id: product.id } });
    await prisma.bundleRule.delete({ where: { id: rule.id } });
    await prisma.coupon.delete({ where: { id: limited.id } });
  }
}

main()
  .catch((e) => { console.error(e); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
