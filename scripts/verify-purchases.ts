// Integration test for lib/admin/purchases.ts (+ the idempotent path through lib/inventory.ts) against a REAL
// PostgreSQL (DATABASE_URL). Everything it creates is tagged and removed afterwards.
//   npm run verify:purchases
import { prisma } from "../lib/prisma";
import { placeOrder, recordPurchase } from "../lib/inventory";
import { uuidv4 } from "../lib/admin/purchase-form-model";
import { pktDateString, purchaseInputSchema, type PurchaseInput } from "../lib/admin/purchase-schema";
import {
  PurchaseError,
  bookPurchase,
  getPurchaseProductByVariant,
  listPurchaseLedger,
  listSuppliers,
  previewPurchase,
  searchPurchaseProducts,
} from "../lib/admin/purchases";

const tag = `ZP${Date.now().toString(36).toUpperCase()}`; // SKU-safe, unique per run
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

const today = pktDateString(new Date());
const lot = (over: Partial<Record<keyof PurchaseInput, unknown>> & { items: { variantId: string; qtyAdded: number; unitCost: number }[] }): PurchaseInput =>
  purchaseInputSchema.parse({
    requestId: uuidv4(),
    lotTitle: `${tag} lot`,
    supplierName: `${tag} Supplier`,
    purchaseDate: today,
    costing: "WEIGHTED_AVERAGE",
    ...over,
  });

const stockCost = async (id: string) => {
  const v = await prisma.productVariant.findUniqueOrThrow({ where: { id }, select: { stockQty: true, costPrice: true } });
  return { stock: v.stockQty, cost: v.costPrice };
};
const customer = { name: "Verify Bot", phone: "03001234567", city: "Karachi", address: "Test address, Block 1" };

async function mkProduct(name: string, variants: { colour: string; size: string; stock: number; cost: number }[]) {
  return prisma.product.create({
    data: {
      title: `${tag} ${name}`,
      slug: `${slugTag}-${name.toLowerCase()}`,
      description: "Integration test product — safe to delete.",
      category: "MEN",
      subCategory: "Test Tees",
      sizeGuideType: "MEN_TOPS",
      basePrice: 1000,
      variants: {
        create: variants.map((v) => ({ sku: `${tag}-${name.slice(0, 3).toUpperCase()}-${v.colour.slice(0, 3).toUpperCase()}-${v.size}`, colorName: v.colour, colorHex: "#1f2a44", size: v.size, costPrice: v.cost, stockQty: v.stock })),
      },
    },
    include: { variants: true },
  });
}

async function main() {
  const alpha = await mkProduct("Alpha", [
    { colour: "Navy", size: "M", stock: 4, cost: 400 },
    { colour: "White", size: "M", stock: 20, cost: 450 },
    { colour: "Navy", size: "L", stock: 0, cost: 400 },
    { colour: "Navy", size: "S", stock: 0, cost: 300 },
  ]);
  const beta = await mkProduct("Beta", [{ colour: "Black", size: "M", stock: 50, cost: 200 }]);
  const v = (p: typeof alpha, colour: string, size: string) => p.variants.find((x) => x.colorName === colour && x.size === size)!;
  const navyM = v(alpha, "Navy", "M");
  const navyL = v(alpha, "Navy", "L");
  const whiteM = v(alpha, "White", "M");
  const blackM = beta.variants[0]!;

  // ───────── product lookup ─────────
  const found = await searchPurchaseProducts(tag);
  check(found.length === 2 && found.every((p) => p.title.startsWith(tag)), "search: finds both fixture products by title", found.map((p) => p.title));
  eq((await searchPurchaseProducts(navyM.sku))[0]?.title, `${tag} Alpha`, "search: finds a product by a variant SKU");
  eq((await searchPurchaseProducts(tag.toLowerCase())).length, 2, "search: case-insensitive");
  eq((await searchPurchaseProducts(`${slugTag}-beta`))[0]?.title, `${tag} Beta`, "search: matches the URL name");
  eq(await searchPurchaseProducts("a"), [], "search: fewer than 2 characters → nothing");
  eq(await searchPurchaseProducts("   "), [], "search: blank → nothing");
  eq((await searchPurchaseProducts(tag, 1)).length, 1, "search: honours the limit");
  eq(await searchPurchaseProducts("%%"), [], "search: % is a literal, not a wildcard that matches every product");
  eq(await searchPurchaseProducts("__"), [], "search: _ is a literal, not 'any character'");
  const alphaDto = found.find((p) => p.id === alpha.id)!;
  eq(alphaDto.variants.map((x) => `${x.colorName}/${x.size}`), ["Navy/S", "Navy/M", "Navy/L", "White/M"], "search: variants sorted by colour, then S→M→L");
  check(alphaDto.variants.every((x) => typeof x.stockQty === "number" && typeof x.costPrice === "number" && /^#/.test(x.colorHex)), "search: live stock, cost and swatch included");

  eq((await getPurchaseProductByVariant(navyM.id))?.id, alpha.id, "by-variant: finds the owning product");
  for (const junk of ["", "nope", "' OR 1=1 --", "x".repeat(200), "a b"]) {
    eq(await getPurchaseProductByVariant(junk), null, `by-variant: ${JSON.stringify(junk.slice(0, 14))} → null (no error)`);
  }

  // ───────── preview ─────────
  const lotA = lot({
    lotTitle: `${tag} T-weighted`,
    invoiceNumber: `INV-${tag}-A`,
    notes: "first lot",
    items: [
      { variantId: navyM.id, qtyAdded: 10, unitCost: 520 }, // 4 @ 400 + 10 @ 520 → 486 (and 1,300+ → "more than double"? no: 520 < 800)
      { variantId: navyL.id, qtyAdded: 6, unitCost: 1000 }, // empty shelf; 1000 ≥ 2 × 400 → warning
    ],
  });
  const before = { m: await stockCost(navyM.id), l: await stockCost(navyL.id) };
  const prev = await previewPurchase(lotA);
  const pm = prev.lines.find((l) => l.variantId === navyM.id)!;
  const pl = prev.lines.find((l) => l.variantId === navyL.id)!;
  eq([pm.stockBefore, pm.stockAfter, pm.costBefore, pm.costAfter, pm.lineTotal], [4, 14, 400, 486, 5200], "preview: weighted average before/after for a variant with stock");
  eq([pl.stockBefore, pl.stockAfter, pl.costAfter], [0, 6, 1000], "preview: empty shelf takes the new cost");
  check(pm.warnings.length === 0 && pl.warnings[0]?.includes("more than double"), "preview: only the suspicious cost is flagged", [pm.warnings, pl.warnings]);
  eq([prev.units, prev.totalCost], [16, 5200 + 6000], "preview: totals");
  check(pm.label === `${tag} Alpha — Navy / M` && pm.sku === navyM.sku, "preview: readable label and SKU");
  eq({ m: await stockCost(navyM.id), l: await stockCost(navyL.id) }, before, "preview: writes nothing");
  eq((await previewPurchase({ ...lotA, costing: "LATEST" })).lines.find((l) => l.variantId === navyM.id)?.costAfter, 520, "preview: LATEST method");
  let err: unknown;
  await previewPurchase(lot({ items: [{ variantId: "does-not-exist", qtyAdded: 1, unitCost: 1 }] })).catch((e) => (err = e));
  check(err instanceof PurchaseError && /no longer exists/.test((err as Error).message), "preview: an unknown variant is a friendly error", String(err));

  // ───────── booking: weighted average, ledger row, dates ─────────
  const bookedA = await bookPurchase(lotA);
  check(!bookedA.replayed && bookedA.units === 16 && bookedA.totalCost === 11200, "book: totals returned", bookedA);
  eq(await stockCost(navyM.id), { stock: 14, cost: 486 }, "book: stock up and cost price rolled (weighted average)");
  eq(await stockCost(navyL.id), { stock: 6, cost: 1000 }, "book: empty shelf → cost price = the lot's cost");
  eq([pm.stockAfter, pm.costAfter], [(await stockCost(navyM.id)).stock, (await stockCost(navyM.id)).cost], "book: matches what the preview promised");
  const rec = await prisma.purchaseRecord.findUniqueOrThrow({ where: { id: bookedA.id }, include: { items: true } });
  check(rec.lotTitle === `${tag} T-weighted` && rec.invoiceNumber === `INV-${tag}-A` && rec.notes === "first lot" && rec.totalCost === 11200 && rec.items.length === 2, "book: ledger row + items stored", rec);
  check(rec.requestId === lotA.requestId, "book: the request id is stored with the row");
  check(Math.abs(rec.purchaseDate.getTime() - Date.now()) < 10_000, "book: today's purchases are stamped with the actual moment");
  eq(bookedA.lines.map((l) => [l.stockNow, l.costNow]).sort(), [[14, 486], [6, 1000]].sort(), "book: result lines carry the figures right after commit");
  check(bookedA.lines.every((l) => l.label.startsWith(`${tag} Alpha — `)), "book: result lines have readable labels");

  const back = await bookPurchase(lot({ lotTitle: `${tag} T-backdated`, purchaseDate: "2026-01-15", items: [{ variantId: blackM.id, qtyAdded: 5, unitCost: 200 }] }));
  eq((await prisma.purchaseRecord.findUniqueOrThrow({ where: { id: back.id } })).purchaseDate.toISOString(), "2026-01-15T07:00:00.000Z", "book: a backdated lot is stamped midday PKT of that day");
  eq(await stockCost(blackM.id), { stock: 55, cost: 200 }, "book: backdating still adds stock now");

  // ───────── LATEST costing ─────────
  await bookPurchase(lot({ lotTitle: `${tag} T-latest`, costing: "LATEST", items: [{ variantId: navyM.id, qtyAdded: 2, unitCost: 333 }] }));
  eq(await stockCost(navyM.id), { stock: 16, cost: 333 }, "book: LATEST sets the cost price to the lot's cost, whatever the stock");

  // ───────── idempotency ─────────
  const dup = lot({ lotTitle: `${tag} T-dup`, items: [{ variantId: whiteM.id, qtyAdded: 3, unitCost: 450 }] });
  const first = await bookPurchase(dup);
  const again = await bookPurchase(dup);
  check(!first.replayed && again.replayed && again.id === first.id, "idempotent: the same request twice → second is flagged as a replay of the first", [first.replayed, again.replayed]);
  eq((await stockCost(whiteM.id)).stock, 23, "idempotent: stock was added exactly once");
  eq(await prisma.purchaseRecord.count({ where: { requestId: dup.requestId } }), 1, "idempotent: one ledger row");
  const changed = await bookPurchase({ ...dup, items: [{ variantId: whiteM.id, qtyAdded: 99, unitCost: 450 }] });
  check(changed.replayed && changed.units === 3, "idempotent: a retry with edited numbers returns what was really recorded", changed);
  eq((await stockCost(whiteM.id)).stock, 23, "idempotent: …and still adds nothing");

  const racing = lot({ lotTitle: `${tag} T-race-same`, items: [{ variantId: whiteM.id, qtyAdded: 4, unitCost: 450 }] });
  const settled = await Promise.allSettled(Array.from({ length: 8 }, () => bookPurchase(racing)));
  check(settled.every((r) => r.status === "fulfilled"), "race (same request ×8): every call resolves", settled.map((r) => (r.status === "rejected" ? String(r.reason) : "ok")));
  const outcomes = settled.map((r) => (r.status === "fulfilled" ? r.value : null)!);
  eq(outcomes.filter((o) => !o.replayed).length, 1, "race (same request ×8): exactly one call actually recorded it");
  check(new Set(outcomes.map((o) => o.id)).size === 1, "race (same request ×8): all calls report the same lot");
  eq(await prisma.purchaseRecord.count({ where: { requestId: racing.requestId } }), 1, "race (same request ×8): one ledger row");
  eq((await stockCost(whiteM.id)).stock, 27, "race (same request ×8): stock went up by 4, not 32");

  // ───────── concurrency between different lots, and against checkouts ─────────
  const base = (await stockCost(blackM.id)).stock;
  await Promise.all(Array.from({ length: 6 }, (_, i) => bookPurchase(lot({ lotTitle: `${tag} T-par-${i}`, items: [{ variantId: blackM.id, qtyAdded: i + 1, unitCost: 200 + i * 10 }] }))));
  const par = await stockCost(blackM.id);
  eq(par.stock, base + 21, "race (6 different lots, one variant): every unit counted");
  check(Number.isInteger(par.cost) && par.cost >= 200 && par.cost <= 250, "race (6 different lots): cost price is a sane whole rupee", par);

  await prisma.productVariant.update({ where: { id: whiteM.id }, data: { stockQty: 20 } });
  const mixed = await Promise.allSettled([
    ...Array.from({ length: 5 }, () => placeOrder({ customer, paymentMethod: "COD", items: [{ variantId: whiteM.id, quantity: 1 }] })),
    ...Array.from({ length: 5 }, (_, i) => bookPurchase(lot({ lotTitle: `${tag} T-mix-${i}`, items: [{ variantId: whiteM.id, qtyAdded: 2, unitCost: 450 }] }))),
  ]);
  check(mixed.every((r) => r.status === "fulfilled"), "race (5 checkouts + 5 purchases): nothing failed", mixed.map((r) => (r.status === "rejected" ? String(r.reason) : "ok")));
  eq((await stockCost(whiteM.id)).stock, 20 - 5 + 10, "race (5 checkouts + 5 purchases): stock arithmetic is exact");

  // ───────── a bad line rolls the whole lot back ─────────
  const keep = await stockCost(blackM.id);
  const atomicId = uuidv4();
  err = undefined;
  await bookPurchase(lot({ requestId: atomicId, items: [{ variantId: blackM.id, qtyAdded: 7, unitCost: 200 }, { variantId: "ghost-variant", qtyAdded: 1, unitCost: 1 }] })).catch((e) => (err = e));
  check(err instanceof PurchaseError, "atomic: a lot with a vanished variant is refused with a friendly error", String(err));
  eq(await stockCost(blackM.id), keep, "atomic: the valid line's stock was not touched");
  eq(await prisma.purchaseRecord.count({ where: { requestId: atomicId } }), 0, "atomic: no ledger row was left behind");

  // ───────── ledger ─────────
  const A = `${tag} Supplier A`;
  const B = `${tag} Supplier B`;
  for (let d = 1; d <= 25; d++) {
    await bookPurchase(lot({ lotTitle: `${tag} Lot ${String(d).padStart(2, "0")}`, supplierName: A, purchaseDate: `2026-03-${String(d).padStart(2, "0")}`, items: [{ variantId: blackM.id, qtyAdded: 1, unitCost: 200 }] }));
  }
  for (let d = 1; d <= 3; d++) {
    await bookPurchase(
      lot({
        lotTitle: `${tag} Bulk ${d}`,
        supplierName: B,
        invoiceNumber: `INV-${tag}-${d}`,
        purchaseDate: `2026-04-0${d}`,
        items: [{ variantId: whiteM.id, qtyAdded: 2, unitCost: 450 }, { variantId: navyM.id, qtyAdded: 3, unitCost: 333 }],
      }),
    );
  }
  const F = (over: Partial<{ q: string; from: string; to: string; page: number }> = {}) => listPurchaseLedger({ q: "", from: "", to: "", page: 1, ...over });

  const pA1 = await F({ q: A });
  eq([pA1.lotCount, pA1.lots.length, pA1.page, pA1.pageCount, pA1.units, pA1.cost], [25, 20, 1, 2, 25, 25 * 200], "ledger: supplier A → 25 lots over 2 pages, totals cover all of them");
  eq(pA1.lots[0]!.lotTitle, `${tag} Lot 25`, "ledger: newest date first");
  const pA2 = await F({ q: A, page: 2 });
  eq([pA2.lots.length, pA2.lots.at(-1)!.lotTitle], [5, `${tag} Lot 01`], "ledger: page 2 holds the oldest five");
  eq((await F({ q: A, page: 9 })).page, 2, "ledger: a page past the end is clamped to the last page");
  eq((await F({ q: A.toLowerCase() })).lotCount, 25, "ledger: search is case-insensitive");
  eq((await F({ q: A, from: "2026-03-10", to: "2026-03-12" })).lots.map((l) => l.lotTitle.slice(-2)), ["12", "11", "10"], "ledger: date range is inclusive at both ends");
  eq((await F({ q: A, from: "2026-03-20" })).lotCount, 6, "ledger: only a start date");
  eq((await F({ q: A, to: "2026-03-02" })).lotCount, 2, "ledger: only an end date");
  eq((await F({ q: A, from: "2026-03-26" })).lotCount, 0, "ledger: a range with nothing in it");
  const empty = await F({ q: "zz-no-such-lot-zz" });
  eq([empty.lotCount, empty.lots.length, empty.pageCount, empty.units, empty.cost], [0, 0, 1, 0, 0], "ledger: no match → empty page, zero totals");

  eq((await F({ q: `INV-${tag}-2` })).lots.map((l) => l.lotTitle), [`${tag} Bulk 2`], "ledger: search finds an invoice number");
  const bySku = await F({ q: whiteM.sku });
  check(bySku.lotCount >= 3 && bySku.lots.every((l) => l.lines.some((x) => x.sku === whiteM.sku)), "ledger: search finds lots containing a SKU", bySku.lotCount);
  const byTitle = await F({ q: `${tag} Beta` });
  eq(byTitle.lotCount, await prisma.purchaseRecord.count({ where: { items: { some: { variantId: blackM.id } } } }), "ledger: search finds lots by product title");
  eq((await F({ q: B })).lotCount, 3, "ledger: supplier B");

  const multi = (await F({ q: `INV-${tag}-1` })).lots[0]!;
  eq(multi.lines.map((l) => `${l.productTitle}|${l.colorName}/${l.size}|${l.qtyAdded}|${l.unitCost}`), [`${tag} Alpha|Navy/M|3|333`, `${tag} Alpha|White/M|2|450`], "ledger: lines carry product/variant/qty/cost, sorted by product then colour");
  eq([multi.units, multi.totalCost], [5, 3 * 333 + 2 * 450], "ledger: lot units and total");

  // Pakistan-day boundaries (UTC+5): 23:30 PKT on the 10th is 18:30Z; 00:30 PKT on the 11th is 19:30Z.
  const C = `${tag} Supplier C`;
  await recordPurchase({ lotTitle: `${tag} late`, supplierName: C, purchaseDate: new Date("2026-03-10T18:30:00Z"), items: [{ variantId: blackM.id, qtyAdded: 1, unitCost: 200 }] });
  await recordPurchase({ lotTitle: `${tag} early`, supplierName: C, purchaseDate: new Date("2026-03-10T19:30:00Z"), items: [{ variantId: blackM.id, qtyAdded: 1, unitCost: 200 }] });
  eq((await F({ q: C, to: "2026-03-10" })).lots.map((l) => l.lotTitle), [`${tag} late`], "ledger: 23:30 PKT belongs to that day, 00:30 PKT to the next");
  eq((await F({ q: C, from: "2026-03-11" })).lots.map((l) => l.lotTitle), [`${tag} early`], "ledger: …so a start date of the 11th keeps only the early one");

  const sup = await listSuppliers();
  check(sup.includes(A) && sup.includes(B) && new Set(sup).size === sup.length, "suppliers: previously used names, no duplicates");
  check(sup.indexOf(`${tag} Supplier`) !== -1 && sup.indexOf(`${tag} Supplier`) < sup.indexOf(A), "suppliers: most recently used first", sup.slice(0, 6));
}

main()
  .then(() => console.log(`\nAll ${passed} checks passed.\n(fixtures cleaned up)`))
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    // order matters: orders → purchases → products (the foreign keys from lines to variants are RESTRICT)
    await prisma.order.deleteMany({ where: { items: { some: { sku: { startsWith: tag } } } } });
    await prisma.purchaseRecord.deleteMany({ where: { OR: [{ supplierName: { startsWith: tag } }, { lotTitle: { startsWith: tag } }, { items: { some: { variant: { sku: { startsWith: tag } } } } }] } });
    await prisma.product.deleteMany({ where: { slug: { startsWith: slugTag } } });
    await prisma.$disconnect();
  });
